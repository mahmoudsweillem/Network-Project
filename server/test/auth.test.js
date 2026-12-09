/**
 * auth.test.js - registration, login and persistent storage (Student 4's feature 1)
 * Owner: Student 4
 *
 * Copies the TA's three checks for "Registration and persistent storage":
 *   1. register + log in, wrong password rejected, no plain-text passwords
 *   2. log in on a second device -> the full history appears
 *   3. restart the server -> no accepted message is lost
 */
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer } = require('../src/index');
const ChatProtoClient = require('../../client/tools/chatproto-client.js');
const { hashPassword, verifyPassword } = require('../src/features/auth');

const WebSocketImpl = globalThis.WebSocket || require('ws');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function eventually(check, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return true;
    await sleep(25);
  }
  return false;
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-auth-'));
const clients = [];
let server;
let base;

async function start() {
  server = await startServer({ port: 0, host: '127.0.0.1', logLevel: 'silent', dataDir });
  base = `http://127.0.0.1:${server.port}`;
}

async function post(p, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(base + p, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function device(user, token) {
  const c = new ChatProtoClient({ user, token, protocol: 'ws', baseUrl: base, WebSocket: WebSocketImpl });
  c.inbox = [];
  c.errors = [];
  c.on('message', (m) => c.inbox.push(m));
  c.on('error', (e) => c.errors.push(e));
  clients.push(c);
  await c.start();
  return c;
}

after(async () => {
  for (const c of clients) c.stop();
  if (server) await server.close();
});

test('check 1: register, log in, wrong password rejected, password stored hashed', async () => {
  await start();
  assert.equal((await post('/register', { user: 'ali', password: 'secret-123' })).status, 201);
  assert.equal((await post('/register', { user: 'ali', password: 'other' })).status, 409, 'duplicate username');
  assert.equal((await post('/register', { user: 'bad name', password: 'secret-123' })).status, 400);
  assert.equal((await post('/register', { user: 'x1', password: '12' })).status, 400, 'password too short');

  const ok = await post('/login', { user: 'ali', password: 'secret-123' });
  assert.equal(ok.status, 200);
  assert.match(ok.body.token, /^[0-9a-f]{64}$/);
  assert.equal((await post('/login', { user: 'ali', password: 'wrong' })).status, 401);
  assert.equal((await post('/login', { user: 'nobody', password: 'wrong' })).status, 401);

  // Look inside the database file: no plain-text password anywhere.
  const raw = fs.readFileSync(path.join(dataDir, 'chat.db')).toString('latin1') +
    (fs.existsSync(path.join(dataDir, 'chat.db-wal')) ? fs.readFileSync(path.join(dataDir, 'chat.db-wal')).toString('latin1') : '');
  assert.ok(!raw.includes('secret-123'), 'the password must not be stored');
  assert.ok(raw.includes('scrypt$'));
});

test('HELLO needs a valid token for that user', async () => {
  await post('/register', { user: 'mona', password: 'pass-mona' });
  const { body } = await post('/login', { user: 'mona', password: 'pass-mona' });

  const stranger = await device('mona', 'not-a-real-token');
  assert.ok(await eventually(() => stranger.errors.some((e) => e.code === 'AUTH_FAILED')));

  const thief = await device('ali', body.token); // mona's token used for ali
  assert.ok(await eventually(() => thief.errors.some((e) => e.code === 'AUTH_FAILED')));

  const real = await device('mona', body.token);
  assert.ok(await eventually(() => real.status === 'online'));
  real.stop();
});

test('messages to users who do not exist are refused', async () => {
  const { body } = await post('/login', { user: 'ali', password: 'secret-123' });
  const a = await device('ali', body.token);
  await eventually(() => a.status === 'online');
  await sleep(50);
  a.send({ to: 'ghost', body: 'hello?' });
  assert.ok(await eventually(() => a.errors.some((e) => e.code === 'UNKNOWN_RECIPIENT')));
  a.stop();
});

test('check 2: logging in on a second device shows the full history', async () => {
  const aliToken = (await post('/login', { user: 'ali', password: 'secret-123' })).body.token;
  const monaToken = (await post('/login', { user: 'mona', password: 'pass-mona' })).body.token;
  const ali = await device('ali', aliToken);
  const mona = await device('mona', monaToken);
  await eventually(() => ali.status === 'online' && mona.status === 'online');
  await sleep(50);
  for (const t of ['h1', 'h2', 'h3']) ali.send({ to: 'mona', body: t });
  assert.ok(await eventually(() => mona.inbox.length === 3));
  mona.send({ to: 'ali', body: 'reply' });
  assert.ok(await eventually(() => ali.inbox.length === 1));

  // Mona logs in on a second phone: new login, new client starting from seq 0.
  const monaToken2 = (await post('/login', { user: 'mona', password: 'pass-mona' })).body.token;
  const phone2 = await device('mona', monaToken2);
  assert.ok(await eventually(() => phone2.inbox.length === 4));
  assert.deepEqual(phone2.inbox.map((m) => m.body), ['h1', 'h2', 'h3', 'reply']);
  for (const c of [ali, mona, phone2]) c.stop();
});

test('check 3: after a server restart no accepted message is lost, and tokens still work', async () => {
  const aliToken = (await post('/login', { user: 'ali', password: 'secret-123' })).body.token;
  const ali = await device('ali', aliToken);
  assert.ok(await eventually(() => ali.status === 'online'));
  await sleep(50);
  const acknowledgments = [];
  ali.on('ack', (ack) => acknowledgments.push(ack.id));
  const id = ali.send({ to: 'mona', body: 'before restart' });
  assert.ok(await eventually(() => acknowledgments.includes(id)), 'ACKed = stored');
  ali.stop();

  await server.close();
  await start(); // same data folder

  // Old token still valid; a fresh device gets everything, including the last message.
  const again = await device('ali', aliToken);
  assert.ok(await eventually(() => again.inbox.some((m) => m.body === 'before restart')));
  const bodies = again.inbox.map((m) => m.body);
  assert.deepEqual(bodies, ['h1', 'h2', 'h3', 'reply', 'before restart']);
  again.stop();
});

test('scrypt hash round trip', async () => {
  const h = await hashPassword('pa$$word');
  assert.ok(h.startsWith('scrypt$16384$8$1$'));
  assert.equal(await verifyPassword('pa$$word', h), true);
  assert.equal(await verifyPassword('password', h), false);
  assert.notEqual(await hashPassword('pa$$word'), h, 'a new salt every time');
});
