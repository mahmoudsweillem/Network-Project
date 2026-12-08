/**
 * router.js
 * Owner: Student 1 (server core)
 *
 * The router decides what to do with every envelope a client sends, and who
 * receives what. It is shared by both protocols: a protocol only hands it the
 * raw text it received (router.receive) and gives each session a send()
 * function.
 *
 * Message path (the one to explain in the oral defense):
 *
 *   phone A --MSG--> protocol --raw text--> router.receive()
 *        -> envelope.parse()        validate, keep only known fields
 *        -> delivery.accept()       store it, give it a sequence number (Student 2)
 *        -> ACK to A                "stored as seq N" (A stops re-sending)
 *        -> DELIVER to B            only to the recipient's sessions
 *                                   (+ A's other devices, so they stay in sync)
 *
 * If B is offline, B simply has no sessions: nothing is sent now. When B
 * reconnects it sends SYNC { lastSeq } and the router replays every stored
 * message after lastSeq. That is how missed messages appear without a refresh.
 *
 * Ordering: envelopes from the same session are processed one after another
 * (a per-session promise chain), so messages 1, 2, 3 from one phone are
 * stored and delivered as 1, 2, 3 even if storage is asynchronous.
 * Different sessions never wait for each other.
 *
 * Rubric items served: "Bi-directional message exchange between all clients"
 * (routing only to the recipient), "Support for simultaneous connections",
 * "Graceful close" (a failed send only removes that one session).
 */
const envelope = require('../protocols/envelope');
const { EVENTS } = require('./events');

const { TYPES, ERROR_CODES, ProtocolError } = envelope;

/**
 * @param {object} deps
 * @param {import('./connectionManager').ConnectionManager} deps.connections
 * @param {{accept: Function, since: Function}} deps.delivery  Student 2's delivery service
 * @param {{verifyHello: Function}} deps.auth                   Student 4's auth (or dev fallback)
 * @param {import('events').EventEmitter} deps.bus
 * @param {object} deps.config
 * @param {object} deps.log
 */
function createRouter({ connections, delivery, auth, bus, config, log }) {
  /** Serializes and sends one envelope to one session. Never throws. */
  function sendTo(session, env) {
    if (session.closed) return false;
    const text = envelope.serialize(env);
    try {
      session.send(text);
      bus.emit(EVENTS.MESSAGE_OUT, {
        sessionId: session.id,
        bytes: Buffer.byteLength(text, 'utf8'),
        type: env.type,
      });
      return true;
    } catch (err) {
      // The client vanished between our check and the send. Drop only this
      // session; every other client keeps working.
      log.warn(`send failed to ${session.userId || session.id}: ${err.message}`);
      connections.remove(session, 'send-failed');
      try {
        session.terminate();
      } catch {
        /* already gone */
      }
      return false;
    }
  }

  function sendError(session, code, message, refId) {
    sendTo(session, envelope.error({ code, message, refId }));
  }

  /** Sends a stored message to every open session of every recipient. */
  function fanOut(message, recipients, originSession) {
    const targets = new Set(recipients);
    targets.add(message.from); // the sender's OTHER devices show it too

    for (const userId of targets) {
      for (const session of connections.sessionsOf(userId)) {
        if (session === originSession) continue; // the sender already has it (ACK)
        if (sendTo(session, envelope.deliver(message))) {
          bus.emit(EVENTS.CHAT_DELIVERED, {
            id: message.id,
            seq: message.seq,
            toUser: userId,
            sessionId: session.id,
            deliveredAt: Date.now(),
          });
        }
      }
    }
  }

  // ---- Handlers, one per client envelope type ------------------------------

  async function onHello(session, env) {
    // Student 4's auth checks the token; until it is merged the dev fallback accepts
    // the username as given.
    const userId = await auth.verifyHello(env);
    if (!userId) {
      sendError(session, ERROR_CODES.AUTH_FAILED, 'login rejected');
      return;
    }
    connections.identify(session, userId);
    sendTo(session, envelope.welcome({ user: userId, sessionId: session.id, protocol: config.protocol }));
  }

  async function onMsg(session, env) {
    const acceptedAt = Date.now();
    const draft = {
      id: env.id,
      from: session.userId, // taken from the session, never from the client
      to: env.to,
      group: env.group,
      ts: env.ts ?? acceptedAt,
      body: env.body, // stored exactly as received
    };

    const result = await delivery.accept(draft);
    if (result.error) {
      sendError(session, result.error.code, result.error.message, env.id);
      return;
    }

    const { message, recipients, duplicate } = result;
    // ACK after storing: if the sender re-sends the same id (its ACK got lost),
    // it gets the same ACK again but nobody receives the message twice.
    sendTo(session, envelope.ack({ id: message.id, seq: message.seq }));
    if (duplicate) {
      log.debug(`duplicate  ${message.id} from ${message.from} ignored`);
      return;
    }

    bus.emit(EVENTS.CHAT_ACCEPTED, {
      id: message.id,
      seq: message.seq,
      from: message.from,
      to: message.to,
      group: message.group,
      clientTs: env.ts,
      acceptedAt,
    });
    log.debug(`message    ${message.from} -> ${message.to || '#' + message.group} seq=${message.seq}`);
    fanOut(message, recipients, session);
  }

  async function onSync(session, env) {
    const missed = await delivery.since(session.userId, env.lastSeq);
    log.debug(`sync       ${session.userId} after seq ${env.lastSeq}: ${missed.length} message(s)`);
    for (const message of missed) {
      if (!sendTo(session, envelope.deliver(message))) break;
    }
  }

  function onPing(session) {
    sendTo(session, envelope.pong());
  }

  async function dispatch(session, env) {
    if (env.type !== TYPES.HELLO && !session.userId) {
      sendError(session, ERROR_CODES.NOT_IDENTIFIED, 'send HELLO first', env.id);
      return;
    }
    switch (env.type) {
      case TYPES.HELLO:
        return onHello(session, env);
      case TYPES.MSG:
        return onMsg(session, env);
      case TYPES.SYNC:
        return onSync(session, env);
      case TYPES.PING:
        return onPing(session);
      default:
        return sendError(session, ERROR_CODES.UNKNOWN_TYPE, `unknown type ${env.type}`);
    }
  }

  /**
   * Entry point for both protocols: one raw text envelope from one session.
   * Never throws and never rejects: a bad envelope gets an ERROR reply and
   * the server keeps running.
   * @returns {Promise<void>} resolves when this envelope has been handled
   */
  function receive(session, rawText) {
    connections.touch(session);
    bus.emit(EVENTS.MESSAGE_IN, {
      sessionId: session.id,
      bytes: Buffer.byteLength(rawText, 'utf8'),
      type: 'raw',
    });

    // Queue behind the previous envelope of the SAME session (keeps order).
    const previous = session.queue || Promise.resolve();
    session.queue = previous.then(async () => {
      if (session.closed) return;
      try {
        const env = envelope.parse(rawText, { maxBodyChars: config.maxBodyChars });
        await dispatch(session, env);
      } catch (err) {
        if (err instanceof ProtocolError) {
          log.warn(`bad envelope from ${session.userId || session.id}: ${err.code} ${err.message}`);
          sendError(session, err.code, err.message, err.refId);
        } else {
          log.error('router error:', err);
          sendError(session, ERROR_CODES.INTERNAL, 'server error, message not stored');
        }
      }
    });
    return session.queue;
  }

  /** For errors detected by a protocol before parsing (e.g. a binary frame). */
  function reject(session, code, message) {
    sendError(session, code, message);
  }

  return { receive, reject, sendTo, fanOut };
}

module.exports = { createRouter };
