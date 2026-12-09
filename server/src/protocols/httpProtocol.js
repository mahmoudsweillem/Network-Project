/**
 * httpProtocol.js  -  Protocol B: ChatProto over HTTP long-polling
 * Owner: Student 2
 *
 * Stack:  ChatProto (JSON envelopes)  /  HTTP/1.1  /  TCP  /  IP  /  Wi-Fi
 *
 * HTTP is request/response: the server can only answer, it can never start a
 * message to the phone. Long-polling simulates server push:
 *
 *   POST /http/open                  -> { sid, pollHoldMs }      start a session
 *   POST /http/send?sid=S            body = ONE ChatProto envelope (HELLO, MSG, SYNC, PING)
 *                                    -> 202 once the envelope has been handled
 *   GET  /http/poll?sid=S&ack=N      the server HOLDS this request until it has
 *                                    something for the phone, or for pollHoldMs
 *                                    (4 s); answer = { last, envelopes: [...] }
 *   POST /http/close?sid=S           leave (sent by the page when it closes)
 *
 * Reliability of the poll channel (the "outbox"):
 *   - Every envelope for a session gets an outbox number n = 1, 2, 3, ...
 *   - A poll answer carries envelopes with their numbers up to `last`.
 *   - The next poll says ack=last: only THEN does the server delete them.
 *   - If a poll answer is lost (phone lost signal while it was on the way),
 *     the phone repeats the poll with the old ack and gets the same envelopes
 *     again. The client ignores DELIVER ids it has already shown, so nothing
 *     is lost and nothing is shown twice.
 *
 * Liveness: a phone that stops polling for more than 6 s (airplane mode) is
 * removed by the same heartbeat as Protocol A (core/heartbeat.js). That is
 * why the hold time (4 s) must stay below the heartbeat timeout (6 s).
 * A phone whose session expired gets 410 Gone and simply opens a new session,
 * sends HELLO and SYNC, and catches up from the message store.
 *
 * Message boundaries: one envelope per POST body; poll answers are a JSON
 * array with one element per envelope. JSON escaping keeps every character.
 *
 * Rubric items served: "Implementation of at least two different
 * application-layer protocols" (Protocol B), and with the delivery service:
 * no loss, no duplication, instant synchronization.
 */
const crypto = require('crypto');
const { sendJson, readBody } = require('../http/httpRouter');
const { EVENTS } = require('../core/events');

const MAX_OUTBOX = 10000; // a session this far behind is broken: drop it

function attachHttpProtocol(ctx) {
  const { connections, router, config, log, httpRouter, bus } = ctx;

  // Hold a poll for at most 4 s and always at least 1 s less than the
  // heartbeat timeout, so a waiting phone is never mistaken for a dead one.
  const pollHoldMs = Math.max(500, Math.min(config.pollHoldMs || 4000, config.heartbeatTimeoutMs - 1000));

  const bySid = new Map(); // sid -> state
  const bySessionId = new Map(); // session.id -> state

  // ---- Session state -------------------------------------------------------

  function openSession(req) {
    const state = { sid: crypto.randomUUID(), outbox: [], nextN: 1, held: null, closed: false };
    state.session = connections.create({
      transport: 'http',
      remoteAddress: req.socket.remoteAddress,
      send: (text) => enqueue(state, text),
      probe: () => {}, // HTTP cannot be pinged: every poll is the sign of life
      terminate: () => closeState(state),
    });
    bySid.set(state.sid, state);
    bySessionId.set(state.session.id, state);
    return state;
  }

  function enqueue(state, text) {
    if (state.closed) throw new Error('http session is closed');
    state.outbox.push({ n: state.nextN++, text });
    if (state.outbox.length > MAX_OUTBOX) throw new Error('outbox overflow: client stopped polling');
    flush(state);
  }

  /** Answers the held poll, if any, with everything in the outbox. */
  function flush(state) {
    const held = state.held;
    if (!held || state.outbox.length === 0) return;
    respondPoll(state, held);
  }

  function respondPoll(state, held, status = 200) {
    clearTimeout(held.timer);
    if (state.held === held) state.held = null;
    if (held.res.writableEnded || held.res.destroyed) return;

    const last = state.outbox.length ? state.outbox[state.outbox.length - 1].n : held.ack;
    // Build the JSON by hand: the envelopes are already serialized text.
    const body = `{"last":${last},"envelopes":[${state.outbox.map((e) => e.text).join(',')}]}`;
    held.res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    held.res.end(body);
  }

  /** Ends a session: answers a held poll with 410 so the phone reconnects. */
  function closeState(state) {
    if (state.closed) return;
    state.closed = true;
    bySid.delete(state.sid);
    bySessionId.delete(state.session.id);
    if (state.held) {
      const held = state.held;
      clearTimeout(held.timer);
      state.held = null;
      if (!held.res.writableEnded) sendJson(held.res, 410, { error: 'session closed' });
    }
  }

  // If the core removes a session (heartbeat timeout, send failure), forget it here too.
  bus.on(EVENTS.SESSION_CLOSE, ({ sessionId }) => {
    const state = bySessionId.get(sessionId);
    if (state) closeState(state);
  });

  /** Finds the session of a request, or answers 410 Gone and returns null. */
  function sessionFrom(url, res) {
    const state = bySid.get(url.searchParams.get('sid') || '');
    if (!state || state.closed) {
      sendJson(res, 410, { error: 'unknown or expired session: open a new one' });
      return null;
    }
    connections.touch(state.session); // any request = the phone is alive
    return state;
  }

  // ---- Routes ----------------------------------------------------------------

  httpRouter.add('POST', '/http/open', (req, res) => {
    const state = openSession(req);
    sendJson(res, 200, { sid: state.sid, pollHoldMs, heartbeatTimeoutMs: config.heartbeatTimeoutMs });
  });

  httpRouter.add('POST', '/http/send', async (req, res, url) => {
    const state = sessionFrom(url, res);
    if (!state) return;
    const text = await readBody(req, config.maxFrameBytes);
    // Wait until the router has handled it, so the phone knows its envelopes
    // were processed in the order it sent them.
    await router.receive(state.session, text);
    sendJson(res, 202, { ok: true });
  });

  httpRouter.add('GET', '/http/poll', (req, res, url) => {
    const state = sessionFrom(url, res);
    if (!state) return;

    // Envelopes up to `ack` reached the phone: forget them.
    const ack = Number.parseInt(url.searchParams.get('ack') || '0', 10);
    if (Number.isInteger(ack) && ack > 0) {
      while (state.outbox.length && state.outbox[0].n <= ack) state.outbox.shift();
    }

    // Only one poll per session is held; an older one is answered now.
    if (state.held) respondPoll(state, state.held);

    const held = { res, ack: Number.isInteger(ack) ? ack : 0, timer: null };
    if (state.outbox.length > 0) {
      respondPoll(state, held); // something is waiting: answer immediately
      return;
    }
    state.held = held;
    held.timer = setTimeout(() => respondPoll(state, held), pollHoldMs); // empty answer, phone re-polls
    res.on('close', () => {
      // The phone closed the request (page closed, network lost).
      if (state.held === held) {
        clearTimeout(held.timer);
        state.held = null;
      }
    });
  });

  httpRouter.add('POST', '/http/close', (req, res, url) => {
    const state = bySid.get(url.searchParams.get('sid') || '');
    if (state) {
      connections.remove(state.session, 'http-close');
      closeState(state);
    }
    res.writeHead(204);
    res.end();
  });

  log.info(`Protocol B ready: ChatProto over HTTP long-polling at /http/* (poll hold ${pollHoldMs} ms)`);

  return {
    close() {
      for (const state of [...bySid.values()]) closeState(state);
    },
  };
}

module.exports = { attachHttpProtocol };
