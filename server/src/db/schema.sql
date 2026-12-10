-- schema.sql
-- Owner: Student 4 (registration + persistent storage, group chat)
--
-- SQLite database: server/data/chat.db. Created automatically on first start.
-- Rubric: "Registration and persistent storage" (users, tokens, messages
-- survive a restart), "Group chat" (groups, one delivery row per member).

-- Registered users. password_hash is "scrypt$N$r$p$salt$hash": the password
-- itself is NEVER stored.
CREATE TABLE IF NOT EXISTS users (
  name          TEXT PRIMARY KEY,
  password_hash TEXT NOT NULL,
  created_at    INTEGER NOT NULL
);

-- Login tokens (random 256-bit). Kept in the database so phones stay logged
-- in after a server restart and reconnect by themselves.
CREATE TABLE IF NOT EXISTS tokens (
  token      TEXT PRIMARY KEY,
  user       TEXT NOT NULL REFERENCES users(name),
  created_at INTEGER NOT NULL
);

-- Groups and their members ("groups" is an SQL keyword, hence chat_groups).
CREATE TABLE IF NOT EXISTS chat_groups (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(name),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id TEXT NOT NULL REFERENCES chat_groups(id),
  user     TEXT NOT NULL REFERENCES users(name),
  PRIMARY KEY (group_id, user)
);

-- Every accepted chat message, one row. seq = the server's sequence number.
-- recipient is set for one-to-one messages, group_id for group messages.
CREATE TABLE IF NOT EXISTS messages (
  seq       INTEGER PRIMARY KEY,
  id        TEXT NOT NULL UNIQUE,      -- sender-made id: UNIQUE = no duplicates
  sender    TEXT NOT NULL,
  recipient TEXT,
  group_id  TEXT,
  ts        INTEGER NOT NULL,
  body      TEXT NOT NULL
);

-- Who must receive each message: one row per recipient. A group message to
-- 4 members has 3 rows (everyone but the sender). Each member's SYNC reads
-- its own rows, so every member gets the message exactly once.
CREATE TABLE IF NOT EXISTS message_recipients (
  user TEXT    NOT NULL,
  seq  INTEGER NOT NULL REFERENCES messages(seq),
  PRIMARY KEY (user, seq)
);

CREATE INDEX IF NOT EXISTS messages_by_sender ON messages(sender, seq);
