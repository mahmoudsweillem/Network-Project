/**
 * devFallbacks.js
 * Owner: Student 1 (server core)
 *
 * The server core depends on parts that other members build:
 *
 *   src/delivery/deliveryService.js   Student 2  store, sequence numbers, replay
 *   src/features/auth.js              Student 4  login tokens
 *   src/metrics/metrics.js            Student 3  live metrics dashboard
 *   src/protocols/httpProtocol.js     Student 2  Protocol B
 *
 * So that the core can be built and tested before those files exist, index.js
 * loads each one with loadOptional(). If a file is not there yet, a simple
 * in-memory fallback from this file is used instead. When a teammate merges
 * the real file, it is picked up automatically, with no change to index.js.
 *
 * The fallbacks are deliberately simple and keep everything in memory: a
 * server restart loses all messages. Student 2's and Student 4's real modules replace them.
 */
const path = require('path');

/**
 * require() a module if it exists, otherwise return the fallback.
 * Only a missing file falls back: a bug INSIDE an existing module still
 * crashes loudly, so mistakes are not hidden.
 */
function loadOptional(relativePath, fallbackFactory, log) {
  const fullPath = path.resolve(__dirname, '..', relativePath);
  let resolved;
  try {
    resolved = require.resolve(fullPath);
  } catch {
    log.warn(`${relativePath} not found -> using the in-memory dev fallback`);
    return { module: fallbackFactory(), isFallback: true };
  }
  return { module: require(resolved), isFallback: false };
}

/**
 * Minimal delivery service with the SAME interface Student 2 implements:
 *
 *   accept(draft) -> Promise<{ message, recipients, duplicate } | { error }>
 *      draft   = { id, from, to?, group?, ts, body }
 *      message = draft + { seq }   seq: global counter 1, 2, 3, ...
 *      recipients = user ids who must receive it
 *      duplicate  = true if this id was already accepted (re-send)
 *
 *   since(userId, lastSeq) -> Promise<message[]>
 *      every stored message for userId with seq > lastSeq, in seq order
 */
function createMemoryDelivery() {
  const messages = []; // in seq order
  const byId = new Map(); // id -> { message, recipients }
  let nextSeq = 1;

  return {
    async accept(draft) {
      const existing = byId.get(draft.id);
      if (existing) return { ...existing, duplicate: true };

      if (draft.group) {
        return {
          error: { code: 'UNKNOWN_RECIPIENT', message: 'group chat is not available in the dev fallback' },
        };
      }
      const message = { ...draft, seq: nextSeq++ };
      const recipients = [draft.to];
      const entry = { message, recipients };
      messages.push(entry);
      byId.set(message.id, entry);
      return { message, recipients, duplicate: false };
    },

    async since(userId, lastSeq) {
      return messages
        .filter((e) => e.message.seq > lastSeq && (e.recipients.includes(userId) || e.message.from === userId))
        .map((e) => e.message);
    },
  };
}

/** Accepts any valid username, with no password. Student 4's auth.js replaces it. */
function createOpenAuth() {
  return {
    async verifyHello(hello) {
      return hello.user;
    },
  };
}

module.exports = { loadOptional, createMemoryDelivery, createOpenAuth };
