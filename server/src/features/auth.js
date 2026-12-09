/**
 * auth.js
 * Owner: Student 4 (registration + persistent storage)
 *
 * Routes:
 *   POST /register  { user, password }  -> 201 { user } | 409 taken | 400 invalid
 *   POST /login     { user, password }  -> 200 { user, token } | 401 wrong username or password
 *   POST /logout    (Authorization: Bearer <token>)  -> 204
 *   GET  /users     (Authorization: Bearer <token>)  -> { users: [names] }  (contacts list)
 *
 * Passwords: hashed with scrypt (Node's built-in crypto), a random 16-byte
 * salt per user, stored as "scrypt$N$r$p$salt$hash". scrypt is deliberately
 * slow and memory-hard, so a stolen database cannot be brute-forced quickly.
 * The plain password is never stored or logged.
 *
 * Tokens: after login the phone gets a random 256-bit token. It sends it in
 * HELLO; verifyHello() accepts the connection only if the token belongs to
 * that user. Tokens are stored in the database, so after a server restart
 * the phones reconnect by themselves without logging in again.
 *
 * Rubric: "Registration and persistent storage" check 1 (register, login,
 * wrong password rejected, no plain-text passwords) and check 2 (log in on a
 * second device -> full history, via SYNC from seq 0).
 */
const crypto = require('crypto');
const { promisify } = require('util');
const { openDatabase } = require('../db/db');
const { sendJson, readBody } = require('../http/httpRouter');

const scrypt = promisify(crypto.scrypt);
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };
const NAME_PATTERN = /^[\p{L}\p{N}_.-]{1,32}$/u; // same rule as ChatProto usernames

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), hash.toString('base64')].join('$');
}

async function verifyPassword(password, stored) {
  const [kind, N, r, p, saltB64, hashB64] = String(stored).split('$');
  if (kind !== 'scrypt') return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
  });
  return crypto.timingSafeEqual(actual, expected); // constant time: no timing leak
}

/** The token from "Authorization: Bearer <token>", or null. */
function tokenFromRequest(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : null;
}

/** The logged-in user of an HTTP request, or null. Used by groups.js too. */
function userFromRequest(db, req) {
  const token = tokenFromRequest(req);
  if (!token) return null;
  const row = db.prepare('SELECT user FROM tokens WHERE token = ?').get(token);
  return row ? row.user : null;
}

async function readJson(req) {
  try {
    const value = JSON.parse(await readBody(req, 16 * 1024));
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

function createAuth(ctx) {
  const db = openDatabase(ctx);
  const { httpRouter, log } = ctx;

  const findUser = db.prepare('SELECT name, password_hash FROM users WHERE name = ?');
  const addUser = db.prepare('INSERT INTO users (name, password_hash, created_at) VALUES (?, ?, ?)');
  const addToken = db.prepare('INSERT INTO tokens (token, user, created_at) VALUES (?, ?, ?)');
  const tokenUser = db.prepare('SELECT user FROM tokens WHERE token = ?');
  const deleteToken = db.prepare('DELETE FROM tokens WHERE token = ?');
  const allUsers = db.prepare('SELECT name FROM users ORDER BY name');

  httpRouter.add('POST', '/register', async (req, res) => {
    const { user, password } = await readJson(req);
    if (typeof user !== 'string' || !NAME_PATTERN.test(user)) {
      return sendJson(res, 400, { error: 'username: 1-32 letters, digits, _ . or -' });
    }
    if (typeof password !== 'string' || password.length < 4 || password.length > 128) {
      return sendJson(res, 400, { error: 'password: 4 to 128 characters' });
    }
    if (findUser.get(user)) return sendJson(res, 409, { error: 'this username is taken' });
    const hash = await hashPassword(password);
    try {
      addUser.run(user, hash, Date.now());
    } catch {
      return sendJson(res, 409, { error: 'this username is taken' }); // two registrations at once
    }
    log.info(`register   ${user}`);
    sendJson(res, 201, { user });
  });

  httpRouter.add('POST', '/login', async (req, res) => {
    const { user, password } = await readJson(req);
    if (typeof user !== 'string' || typeof password !== 'string') {
      return sendJson(res, 400, { error: 'user and password are required' });
    }
    const row = findUser.get(user);
    // Same answer for "no such user" and "wrong password": nobody can probe usernames.
    if (!row || !(await verifyPassword(password, row.password_hash))) {
      log.info(`login      ${user} rejected`);
      return sendJson(res, 401, { error: 'wrong username or password' });
    }
    const token = crypto.randomBytes(32).toString('hex');
    addToken.run(token, user, Date.now());
    log.info(`login      ${user}`);
    sendJson(res, 200, { user, token });
  });

  httpRouter.add('POST', '/logout', (req, res) => {
    const token = tokenFromRequest(req);
    if (token) deleteToken.run(token);
    res.writeHead(204);
    res.end();
  });

  httpRouter.add('GET', '/users', (req, res) => {
    if (!userFromRequest(db, req)) return sendJson(res, 401, { error: 'log in first' });
    sendJson(res, 200, { users: allUsers.all().map((r) => r.name) });
  });

  return {
    /** HELLO is accepted only with a token that belongs to that user. */
    async verifyHello(hello) {
      if (!hello.token) return null;
      const row = tokenUser.get(hello.token);
      return row && row.user === hello.user ? row.user : null;
    },
    /** Used by the delivery service to refuse messages to unknown users. */
    async userExists(name) {
      return Boolean(findUser.get(name));
    },
  };
}

module.exports = { createAuth, hashPassword, verifyPassword, userFromRequest, tokenFromRequest, readJson };
