/**
 * httpProtocol.test.js - Protocol B end to end, through the shared client library
 * Owner: Student 2
 *
 * Starts the server with --protocol=http and drives it with
 * client/tools/chatproto-client.js, the same code the phones run. The last
 * test runs the same library over Protocol A, so both transports are covered.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer } = require('../src/index');
const ChatProtoClient = require('../../client/tools/chatproto-client.js');

const WebSocketImpl = globalThis.WebSocket || require('ws');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function eventually(check, timeoutMs = 3000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await check()) return true;
    await sleep(25);
  }
  return false;
}

let server;
let base;
const clients = [];

/** A fake phone: a ChatProtoClient that records what it receives. */
async function phone(user, protocol = 'http', baseUrl = base) {
  // A fetch we can "cut", like switching on airplane mode: requests then hang forever.
  const network = { up: true };
  const fakeFetch = (...args) => (network.up ? fetch(...args) : new Promise(() => {}));
  const c = new ChatProtoClient({ user, protocol, baseUrl, WebSocket: WebSocketImpl, fetch: fakeFetch });
  c.network = network;
  c.inbox = [];
  c.errors = [];
  c.on('message', (m) => c.inbox.push(m));
  c.on('error', (e) => c.errors.push(e));
  clients.push(c);
  await c.start();
  assert.ok(await eventually(() => c.status === 'online'), `${user} did not come online`);
  await sleep(50); // HELLO handled
  return c;
}
const bodies = (c) => c.inbox.map((m) => m.body);
async function health() {
  return (await fetch(`${base}/health`)).json();
}

before(async () => {
  server = await startServer({
    port: 0,
    host: '127.0.0.1',
    protocol: 'http',
    logLevel: 'silent',
    openAuth: true, // these tests check the protocol, not login
    heartbeatIntervalMs: 100,
    heartbeatTimeoutMs: 1200,
    pollHoldMs: 500,
    dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'chat-http-')),
    perfDir: fs.mkdtempSync(path.join(os.tmpdir(), 'chat-perf-')),
  });
  base = `http://127.0.0.1:${server.port}`;
});

after(async () => {
  for (const c of clients) c.stop();
  await server.close();
});

test('Protocol B: clients connect and appear in the active-connection count', async () => {
  const before = (await health()).activeConnections;
  await phone('h_conn_a');
  await phone('h_conn_b');
  assert.equal((await health()).activeConnections, before + 2);
  assert.equal((await health()).protocol, 'http');
});

test('Protocol B: a message reaches only its recipient, replies work both ways', async () => {
  const a = await phone('h_bi_a');
  const b = await phone('h_bi_b');
  const c = await phone('h_bi_c');
  a.send({ to: 'h_bi_b', body: 'hello B' });
  assert.ok(await eventually(() => bodies(b).includes('hello B')));
  b.send({ to: 'h_bi_a', body: 'hi A' });
  assert.ok(await eventually(() => bodies(a).includes('hi A')));
  await sleep(200);
  assert.equal(c.inbox.length, 0);
});

test('Protocol B: delivery is pushed through the held poll in well under a second', async () => {
  const a = await phone('h_fast_a');
  const b = await phone('h_fast_b');
  await sleep(100); // B's poll is now held
  const start = Date.now();
  a.send({ to: 'h_fast_b', body: 'quick' });
  assert.ok(await eventually(() => bodies(b).includes('quick')));
  assert.ok(Date.now() - start < 500, `took ${Date.now() - start} ms`);
});

test('Protocol B: special characters arrive exactly as typed', async () => {
  const a = await phone('h_enc_a');
  const b = await phone('h_enc_b');
  const text = 'مرحبا "q" \'s\' {b} [x] |p| \\ \\n \\t literal\nline 2\n\ttab 😀';
  a.send({ to: 'h_enc_b', body: text });
  assert.ok(await eventually(() => b.inbox.length === 1));
  assert.equal(b.inbox[0].body, text);
});

test('Protocol B: a burst of 50 numbered messages arrives complete and in order', async () => {
  const a = await phone('h_burst_a');
  const b = await phone('h_burst_b');
  for (let i = 1; i <= 50; i++) a.send({ to: 'h_burst_b', body: String(i) });
  assert.ok(await eventually(() => b.inbox.length >= 50, 5000));
  await sleep(200);
  assert.deepEqual(bodies(b).map(Number), Array.from({ length: 50 }, (_, i) => i + 1));
  assert.equal(a.pending.size, 0, 'every message was ACKed');
});

test('Protocol B: an offline phone gets every missed message once, without a refresh', async () => {
  const a = await phone('h_off_a');
  const b = await phone('h_off_b');
  a.send({ to: 'h_off_b', body: '0' });
  assert.ok(await eventually(() => b.inbox.length === 1));

  b.stop(); // airplane mode: B stops polling
  for (const n of ['1', '2', '3']) a.send({ to: 'h_off_b', body: n });
  await eventually(() => a.pending.size === 0);
  await b.start(); // network back: the library reconnects and SYNCs by itself
  assert.ok(await eventually(() => b.inbox.length === 4, 4000));
  await sleep(200);
  assert.deepEqual(bodies(b), ['0', '1', '2', '3']);
});

test('Protocol B: a phone that stops polling is dropped by the heartbeat; others keep chatting', async () => {
  const a = await phone('h_drop_a');
  const b = await phone('h_drop_b');
  const c = await phone('h_drop_c');
  const count = (await health()).activeConnections;

  // Airplane mode: from now on A's requests never reach the server.
  a.network.up = false;
  a.reconnectNow(); // drop its current requests; the new ones hang

  b.send({ to: 'h_drop_c', body: 'still fine' });
  assert.ok(await eventually(() => bodies(c).includes('still fine')));
  assert.ok(await eventually(async () => (await health()).activeConnections <= count - 1, 4000));
});

test('Protocol B: a re-sent MSG with the same id is delivered once', async () => {
  const a = await phone('h_dup_a');
  const b = await phone('h_dup_b');
  const id = ChatProtoClient.newId();
  const env = { type: 'MSG', id, to: 'h_dup_b', ts: Date.now(), body: 'once' };
  a.sendEnvelope(env);
  a.sendEnvelope(env);
  await sleep(400);
  assert.equal(b.inbox.filter((m) => m.id === id).length, 1);
});

test('Protocol B: a lost poll answer is sent again (ack cursor)', async () => {
  const open = await (await fetch(`${base}/http/open`, { method: 'POST' })).json();
  const post = (env) =>
    fetch(`${base}/http/send?sid=${open.sid}`, { method: 'POST', body: JSON.stringify({ v: 1, ...env }) });
  await post({ type: 'HELLO', user: 'h_raw' });
  const first = await (await fetch(`${base}/http/poll?sid=${open.sid}&ack=0`)).json();
  assert.equal(first.envelopes[0].type, 'WELCOME');
  // Pretend that answer never arrived: poll again with ack=0 -> same envelopes.
  const again = await (await fetch(`${base}/http/poll?sid=${open.sid}&ack=0`)).json();
  assert.equal(again.envelopes[0].type, 'WELCOME');
  // Acknowledge it -> it is gone.
  await post({ type: 'PING' });
  const third = await (await fetch(`${base}/http/poll?sid=${open.sid}&ack=${again.last}`)).json();
  assert.deepEqual(third.envelopes.map((e) => e.type), ['PONG']);
});

test('Protocol B: an unknown session gets 410 Gone', async () => {
  const res = await fetch(`${base}/http/poll?sid=does-not-exist&ack=0`);
  assert.equal(res.status, 410);
});

test('Protocol B: two phones sending at the same moment both arrive', async () => {
  const a = await phone('h_same_a');
  const b = await phone('h_same_b');
  const c = await phone('h_same_c');
  a.send({ to: 'h_same_c', body: 'A' });
  b.send({ to: 'h_same_c', body: 'B' });
  assert.ok(await eventually(() => c.inbox.length === 2));
  assert.deepEqual(bodies(c).sort(), ['A', 'B']);
});

test('perf results upload is saved as a CSV', async () => {
  const csv = 'label,protocol,sample\nx,http,1\n';
  const res = await fetch(`${base}/perf/results?label=../evil`, { method: 'POST', body: csv });
  assert.equal(res.status, 201);
  const { file } = await res.json();
  const name = path.basename(file);
  assert.ok(name.startsWith('___evil-'), name); // "../" was neutralised
  assert.ok(name.endsWith('.csv'));
  assert.equal(path.resolve(path.dirname(file)), path.resolve(server.ctx.config.perfDir)); // stayed in the results folder
});

test('the same client library works over Protocol A (WebSocket)', async () => {
  const wsServer = await startServer({
    port: 0,
    host: '127.0.0.1',
    protocol: 'ws',
    logLevel: 'silent',
    openAuth: true,
    dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'chat-ws-')),
  });
  const wsBase = `http://127.0.0.1:${wsServer.port}`;
  try {
    const a = await phone('w_a', 'auto', wsBase); // 'auto' reads /config -> ws
    const b = await phone('w_b', 'auto', wsBase);
    assert.equal(a.protocol, 'ws');
    for (let i = 1; i <= 20; i++) a.send({ to: 'w_b', body: String(i) });
    assert.ok(await eventually(() => b.inbox.length === 20));
    b.stop();
    a.send({ to: 'w_b', body: 'while offline' });
    await eventually(() => a.pending.size === 0);
    await b.start();
    assert.ok(await eventually(() => bodies(b).includes('while offline')));
    await sleep(100);
    assert.equal(b.inbox.length, 21);
    a.stop();
    b.stop();
  } finally {
    await wsServer.close();
  }
});
