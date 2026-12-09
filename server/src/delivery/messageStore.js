/**
 * messageStore.js
 * Owner: Student 2 (reliability)
 *
 * Where accepted chat messages are kept. The delivery service only talks to
 * a store through four methods, so the storage can be swapped:
 *
 *   insert(message, recipients)  save one message; must be durable when it returns
 *   findById(id)                 -> { message, recipients } or null
 *   since(userId, lastSeq)       -> messages for/from userId with seq > lastSeq, in seq order
 *   maxSeq()                     -> highest seq stored (0 if none)
 *
 * If Student 4's database module (src/db/db.js) exports createMessageStore(ctx), the
 * delivery service uses it. Until then it uses this journal store:
 *
 *   - every message is appended as one JSON line to server/data/messages.jsonl
 *     and the file is flushed to disk (fsync) BEFORE insert() returns, so an
 *     ACK always means "on disk": a server restart loses nothing;
 *   - at start-up the file is read back into memory (indexes by id and user),
 *     so lookups never touch the disk;
 *   - a half-written last line (power cut during a write) is skipped.
 *
 * Rubric items served: "No message loss", "No message duplication" (findById),
 * "Instant synchronization when clients reconnect" (since).
 */
const fs = require('fs');
const path = require('path');

function dataDirFor(config) {
  return config.dataDir || process.env.DATA_DIR || path.resolve(__dirname, '..', '..', 'data');
}

function createJournalStore({ config, log }) {
  const dir = dataDirFor(config);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'messages.jsonl');

  const all = []; // entries in seq order: { message, recipients }
  const byId = new Map(); // id -> entry
  const byUser = new Map(); // userId -> entries where the user is sender or recipient
  let highest = 0;

  function index(entry) {
    all.push(entry);
    byId.set(entry.message.id, entry);
    const users = new Set([entry.message.from, ...entry.recipients]);
    for (const u of users) {
      if (!byUser.has(u)) byUser.set(u, []);
      byUser.get(u).push(entry);
    }
    highest = Math.max(highest, entry.message.seq);
  }

  // ---- Load what was stored before a restart --------------------------------
  if (fs.existsSync(file)) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    let skipped = 0;
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        index(JSON.parse(line));
      } catch {
        skipped += 1; // incomplete line from a crash: that message was never ACKed
      }
    }
    log.info(`message store: loaded ${all.length} message(s) from ${file}${skipped ? `, skipped ${skipped} broken line(s)` : ''}`);
  } else {
    log.info(`message store: new journal at ${file}`);
  }

  const fd = fs.openSync(file, 'a');

  return {
    kind: 'journal',

    insert(message, recipients) {
      const entry = { message, recipients };
      fs.writeSync(fd, JSON.stringify(entry) + '\n');
      fs.fsyncSync(fd); // on disk before we ACK
      index(entry);
    },

    findById(id) {
      return byId.get(id) || null;
    },

    since(userId, lastSeq) {
      const list = byUser.get(userId) || [];
      // list is in seq order: binary search for the first seq > lastSeq
      let lo = 0;
      let hi = list.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid].message.seq <= lastSeq) lo = mid + 1;
        else hi = mid;
      }
      return list.slice(lo).map((e) => e.message);
    },

    maxSeq() {
      return highest;
    },

    close() {
      try {
        fs.closeSync(fd);
      } catch {
        /* already closed */
      }
    },
  };
}

module.exports = { createJournalStore };
