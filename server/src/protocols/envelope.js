/**
 * envelope.js
 * Owner: Student 1 (shared by Protocol A and Protocol B)
 *
 * "ChatProto" is our application-layer message format. Every message on the
 * wire, whatever the transport, is ONE JSON object called an envelope:
 *
 *   { "v": 1, "type": "MSG", "id": "...", "to": "sara", "ts": 1733580000000, "body": "hi" }
 *
 * Why JSON:
 *   - JSON.stringify escapes quotes, backslashes, newlines, tabs, braces and
 *     the pipe character for us, and JSON.parse restores them exactly. So the
 *     TA's test message (Arabic, "quotes", {braces}, |pipe|, \backslash,
 *     literal \n and \t, several lines) arrives byte-for-byte as typed.
 *   - We never use a home-made separator such as "|" to split fields, which
 *     would break as soon as a user types that character.
 *   - Message boundaries come from the transport: one WebSocket frame (A) or
 *     one HTTP request/response (B) carries one envelope, so two messages are
 *     never merged or split.
 *
 * Rule for the body: the server NEVER trims, re-encodes or edits `body`.
 *
 * Rubric items served: "Correct message encapsulation with no errors",
 * "Implementation of at least two application-layer protocols" (the format
 * both protocols share), PDF "clear description of the protocols".
 */
const PROTOCOL_VERSION = 1;

/** Every envelope type in ChatProto. */
const TYPES = Object.freeze({
  // client -> server
  HELLO: 'HELLO', // "I am user X" (first envelope on every connection)
  MSG: 'MSG', // a chat message to one user (to) or to a group (group)
  SYNC: 'SYNC', // "send me everything after sequence number N"
  PING: 'PING', // application-level keep-alive (used by Protocol B)
  // server -> client
  WELCOME: 'WELCOME', // reply to HELLO: identity accepted
  ACK: 'ACK', // "your message <id> is stored and has sequence number <seq>"
  DELIVER: 'DELIVER', // a chat message for you (live or replayed)
  PONG: 'PONG', // reply to PING
  ERROR: 'ERROR', // something was wrong with an envelope you sent
});

const CLIENT_TYPES = new Set([TYPES.HELLO, TYPES.MSG, TYPES.SYNC, TYPES.PING]);

/** Error codes sent back inside ERROR envelopes. */
const ERROR_CODES = Object.freeze({
  BAD_JSON: 'BAD_JSON',
  BAD_FORMAT: 'BAD_FORMAT',
  BAD_VERSION: 'BAD_VERSION',
  UNKNOWN_TYPE: 'UNKNOWN_TYPE',
  NOT_IDENTIFIED: 'NOT_IDENTIFIED',
  AUTH_FAILED: 'AUTH_FAILED',
  BINARY_NOT_SUPPORTED: 'BINARY_NOT_SUPPORTED',
  TOO_LARGE: 'TOO_LARGE',
  UNKNOWN_RECIPIENT: 'UNKNOWN_RECIPIENT',
  INTERNAL: 'INTERNAL',
});

/** Thrown by parse(); the router turns it into an ERROR envelope. */
class ProtocolError extends Error {
  constructor(code, message, refId) {
    super(message);
    this.name = 'ProtocolError';
    this.code = code;
    this.refId = refId; // id of the message that caused the error, if known
  }
}

// Usernames and group ids: letters (any language, so Arabic names work),
// digits, underscore, dot and dash, 1 to 32 characters.
const NAME_PATTERN = /^[\p{L}\p{N}_.-]{1,32}$/u;
// Message ids are created by the sender (crypto.randomUUID() in the browser).
const ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

function fail(code, message, refId) {
  throw new ProtocolError(code, message, refId);
}

function requireName(value, field, refId) {
  if (typeof value !== 'string' || !NAME_PATTERN.test(value)) {
    fail(ERROR_CODES.BAD_FORMAT, `"${field}" must be 1-32 letters, digits, _ . or -`, refId);
  }
  return value;
}

/**
 * Parses and validates one envelope received from a client.
 * Returns a NEW object containing only the fields we know, so a client can
 * never sneak in extra fields (for example a fake "from" or "seq").
 *
 * @param {string} raw            the text of one WebSocket frame / HTTP body
 * @param {{maxBodyChars:number}} limits
 * @returns {object} a clean envelope
 * @throws {ProtocolError}
 */
function parse(raw, { maxBodyChars = 4000 } = {}) {
  if (typeof raw !== 'string') fail(ERROR_CODES.BAD_FORMAT, 'envelope must be text');

  let obj;
  try {
    obj = JSON.parse(raw);
  } catch {
    fail(ERROR_CODES.BAD_JSON, 'envelope is not valid JSON');
  }
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
    fail(ERROR_CODES.BAD_FORMAT, 'envelope must be a JSON object');
  }

  const refId = typeof obj.id === 'string' ? obj.id : undefined;
  if (obj.v !== PROTOCOL_VERSION) {
    fail(ERROR_CODES.BAD_VERSION, `unsupported version, expected v=${PROTOCOL_VERSION}`, refId);
  }
  if (!CLIENT_TYPES.has(obj.type)) {
    fail(ERROR_CODES.UNKNOWN_TYPE, `unknown or server-only type "${obj.type}"`, refId);
  }

  switch (obj.type) {
    case TYPES.HELLO: {
      const clean = { type: TYPES.HELLO, user: requireName(obj.user, 'user') };
      if (obj.token !== undefined) {
        if (typeof obj.token !== 'string' || obj.token.length > 512) {
          fail(ERROR_CODES.BAD_FORMAT, '"token" must be a string');
        }
        clean.token = obj.token;
      }
      return clean;
    }

    case TYPES.MSG: {
      if (typeof obj.id !== 'string' || !ID_PATTERN.test(obj.id)) {
        fail(ERROR_CODES.BAD_FORMAT, '"id" must be 8-64 characters [A-Za-z0-9_-]');
      }
      const hasTo = obj.to !== undefined;
      const hasGroup = obj.group !== undefined;
      if (hasTo === hasGroup) {
        fail(ERROR_CODES.BAD_FORMAT, 'a MSG needs exactly one of "to" or "group"', refId);
      }
      if (typeof obj.body !== 'string' || obj.body.length === 0) {
        fail(ERROR_CODES.BAD_FORMAT, '"body" must be a non-empty string', refId);
      }
      if (obj.body.length > maxBodyChars) {
        fail(ERROR_CODES.TOO_LARGE, `"body" is longer than ${maxBodyChars} characters`, refId);
      }
      if (obj.ts !== undefined && !Number.isFinite(obj.ts)) {
        fail(ERROR_CODES.BAD_FORMAT, '"ts" must be a number (ms since epoch)', refId);
      }
      const clean = { type: TYPES.MSG, id: obj.id, body: obj.body, ts: obj.ts ?? null };
      if (hasTo) clean.to = requireName(obj.to, 'to', refId);
      else clean.group = requireName(obj.group, 'group', refId);
      return clean;
    }

    case TYPES.SYNC: {
      if (!Number.isInteger(obj.lastSeq) || obj.lastSeq < 0) {
        fail(ERROR_CODES.BAD_FORMAT, '"lastSeq" must be an integer >= 0');
      }
      return { type: TYPES.SYNC, lastSeq: obj.lastSeq };
    }

    case TYPES.PING:
      return { type: TYPES.PING };

    default:
      // Unreachable because of the CLIENT_TYPES check above.
      return fail(ERROR_CODES.UNKNOWN_TYPE, 'unknown type');
  }
}

/** Turns an envelope object into wire text. Adds the version field. */
function serialize(envelope) {
  return JSON.stringify({ v: PROTOCOL_VERSION, ...envelope });
}

// ---- Builders for server -> client envelopes -------------------------------

function welcome({ user, sessionId, protocol }) {
  return { type: TYPES.WELCOME, user, sessionId, protocol, serverTime: Date.now() };
}

function ack({ id, seq }) {
  return { type: TYPES.ACK, id, seq };
}

/** A stored chat message, as the recipient sees it. */
function deliver(message) {
  const env = {
    type: TYPES.DELIVER,
    id: message.id,
    seq: message.seq,
    from: message.from,
    ts: message.ts,
    body: message.body,
  };
  if (message.group) env.group = message.group;
  else env.to = message.to;
  return env;
}

function pong() {
  return { type: TYPES.PONG, serverTime: Date.now() };
}

function error({ code, message, refId }) {
  const env = { type: TYPES.ERROR, code, message };
  if (refId) env.refId = refId;
  return env;
}

module.exports = {
  PROTOCOL_VERSION,
  TYPES,
  ERROR_CODES,
  ProtocolError,
  parse,
  serialize,
  welcome,
  ack,
  deliver,
  pong,
  error,
};
