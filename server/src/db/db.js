/**
 * db.js
 * Owner: Student 4 (registration + persistent storage)
 *
 * Opens the SQLite database (server/data/chat.db) with Node's built-in
 * `node:sqlite` module, so nothing has to be compiled or installed
 * (needs Node.js 22.5 or newer).
 *
 * Durability settings:
 *   journal_mode = WAL   readers never block the writer
 *   synchronous  = FULL  a COMMIT returns only once the data is on disk
 * so when insert() returns, the message survives a crash or a restart, and
 * only then does the router send the ACK.
 *
 * Also exports createMessageStore(ctx): Student 2's delivery service picks it up
 * automatically and stores every chat message in this database instead of
 * its journal file.
 *
 * Rubric: "Registration and persistent storage" check 3 (restart the server,
 * no accepted message is lost) and check 2 (full history on a second device).
 */
const fs = require('fs');
const path = require('path');

let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch {
  throw new Error(`The database needs Node.js 22.5 or newer (you have ${process.version}). Install the current LTS from nodejs.org.`);
}

const SCHEMA = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
const open = new Map(); // file -> DatabaseSync (one connection per file, shared by auth, groups, messages)

/** Returns the database for this server (opens it on first use). */
function openDatabase(ctx) {
  const dir = ctx.config.dataDir;
  const file = path.join(dir, 'chat.db');
  if (open.has(file)) return open.get(file);

  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  open.set(file, db);
  if (ctx.log) ctx.log.info(`database: ${file}`);

  const close = () => {
    if (open.get(file) === db) {
      open.delete(file);
      db.close();
    }
  };
  if (Array.isArray(ctx.onClose)) ctx.onClose.push(close);
  db.closeDatabase = close;
  return db;
}

/** Runs fn inside one transaction: all of it is saved, or none of it. */
function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function rowToMessage(row) {
  const message = { id: row.id, seq: row.seq, from: row.sender, ts: row.ts, body: row.body };
  if (row.group_id) message.group = row.group_id;
  else message.to = row.recipient;
  return message;
}

/**
 * Message store with the interface Student 2's delivery service expects:
 * insert, findById, since, maxSeq (see docs/server-interfaces.md).
 */
function createMessageStore(ctx) {
  const db = openDatabase(ctx);
  const insertMessage = db.prepare(
    'INSERT INTO messages (seq, id, sender, recipient, group_id, ts, body) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const insertRecipient = db.prepare('INSERT OR IGNORE INTO message_recipients (user, seq) VALUES (?, ?)');
  const byId = db.prepare('SELECT * FROM messages WHERE id = ?');
  const recipientsOf = db.prepare('SELECT user FROM message_recipients WHERE seq = ? ORDER BY user');
  const sinceQuery = db.prepare(`
    SELECT * FROM messages
     WHERE seq > ?
       AND (sender = ? OR seq IN (SELECT seq FROM message_recipients WHERE user = ? AND seq > ?))
     ORDER BY seq`);
  const maxSeqQuery = db.prepare('SELECT COALESCE(MAX(seq), 0) AS max FROM messages');

  return {
    kind: 'sqlite',

    insert(message, recipients) {
      transaction(db, () => {
        insertMessage.run(
          message.seq,
          message.id,
          message.from,
          message.to ?? null,
          message.group ?? null,
          Math.round(message.ts),
          message.body
        );
        for (const user of recipients) insertRecipient.run(user, message.seq);
      }); // COMMIT with synchronous=FULL: on disk when this returns
    },

    findById(id) {
      const row = byId.get(id);
      if (!row) return null;
      return { message: rowToMessage(row), recipients: recipientsOf.all(row.seq).map((r) => r.user) };
    },

    since(userId, lastSeq) {
      return sinceQuery.all(lastSeq, userId, userId, lastSeq).map(rowToMessage);
    },

    maxSeq() {
      return maxSeqQuery.get().max;
    },

    close() {
      db.closeDatabase();
    },
  };
}

module.exports = { openDatabase, transaction, createMessageStore };
