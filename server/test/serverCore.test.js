/**
 * serverCore.test.js - automated checks for Student 1's rubric items
 * Owner: Student 1
 *
 * Run:  npm test      (from the server/ folder)
 *
 * Each test copies a step the TA does in the evaluation, so a green run means
 * the server core passes those steps (the real phones still need a manual
 * run-through on the hotspot).
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('../src/index');
const { connectPhone, newId, sleep, eventually } = require('./helpers');

let server;
const phones = [];

async function phone(user, options) {
  const p = await connectPhone(server.port, user, options);
  phones.push(p);
  return p;
}

async function health() {
  const res = await fetch(`http://127.0.0.1:${server.port}/health`);
  return res.json();
}

before(async () => {
  server = await startServer({
    port: 0, // any free port
    host: '127.0.0.1',
    logLevel: 'silent',
    // a fresh, empty message store for every test run (Student 2's journal store)
    dataDir: require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'chat-core-')),
    // these tests check routing, not login: accept any username
    openAuth: true,
    heartbeatIntervalMs: 100, // short timings so the heartbeat test is fast
    heartbeatTimeoutMs: 400,
  });
});

after(async () => {
  for (const p of phones) p.ws.terminate();
  await server.close();
});

test('all clients connect and show in the active-connection count; a phone can leave and rejoin', async () => {
  const before = (await health()).activeConnections;
  const a = await phone('conn_a');
  await phone('conn_b');
  await phone('conn_c');
  assert.equal((await health()).activeConnections, before + 3);

  a.close();
  assert.ok(await eventually(async () => (await health()).activeConnections === before + 2));

  await phone('conn_a'); // rejoins with nothing edited
  assert.equal((await health()).activeConnections, before + 3);
  assert.ok((await health()).onlineUsers.includes('conn_a'));
});

test('a one-to-one message reaches only its recipient, and replies work both ways', async () => {
  const a = await phone('bi_a');
  const b = await phone('bi_b');
  const c = await phone('bi_c');

  const sent = await a.chat('bi_b', 'hello B');
  const got = await b.waitFor((e) => e.type === 'DELIVER' && e.id === sent.id);
  assert.equal(got.from, 'bi_a');
  assert.equal(got.body, 'hello B');

  const reply = await b.chat('bi_a', 'hi A');
  await a.waitFor((e) => e.type === 'DELIVER' && e.id === reply.id);

  await sleep(100);
  assert.equal(c.delivered().length, 0, 'C must not see the A<->B conversation');
});

test('message circle A->B->C->D->A: every phone sends once and receives once', async () => {
  const names = ['ring_a', 'ring_b', 'ring_c', 'ring_d'];
  const ring = [];
  for (const n of names) ring.push(await phone(n));
  for (let i = 0; i < ring.length; i++) await ring[i].chat(names[(i + 1) % names.length], `from ${names[i]}`);
  for (let i = 0; i < ring.length; i++) {
    const prev = names[(i + ring.length - 1) % ring.length];
    const msg = await ring[i].waitFor((e) => e.type === 'DELIVER' && e.from === prev);
    assert.equal(msg.body, `from ${prev}`);
    assert.equal(ring[i].delivered().length, 1);
  }
});

test('special characters arrive exactly as typed (Arabic, quotes, braces, pipe, backslash, literal \\n \\t, real newlines)', async () => {
  const a = await phone('enc_a');
  const b = await phone('enc_b');
  const text =
    'مرحبا يا صديقي "double" \'single\' {braces} [brackets] |pipe| \\backslash\\ ' +
    'literal \\n and \\t typed as characters\nsecond line\n\tthird line with a real tab 😀';
  const sent = await a.chat('enc_b', text);
  const got = await b.waitFor((e) => e.type === 'DELIVER' && e.id === sent.id);
  assert.equal(got.body, text);
});

test('a fast burst of numbered messages arrives complete, in order, with no gaps or repeats', async () => {
  const a = await phone('burst_a');
  const b = await phone('burst_b');
  const count = 50;
  for (let i = 1; i <= count; i++) a.send({ type: 'MSG', id: newId(), to: 'burst_b', ts: Date.now(), body: String(i) });

  assert.ok(await eventually(() => b.delivered().length >= count, 3000));
  await sleep(100);
  const numbers = b.delivered().map((e) => Number(e.body));
  assert.deepEqual(numbers, Array.from({ length: count }, (_, i) => i + 1));
});

test('two phones sending at the exact same moment: both messages arrive complete', async () => {
  const a = await phone('same_a');
  const b = await phone('same_b');
  const c = await phone('same_c');
  const idA = newId();
  const idB = newId();
  a.send({ type: 'MSG', id: idA, to: 'same_c', ts: Date.now(), body: 'from A at the same time' });
  b.send({ type: 'MSG', id: idB, to: 'same_c', ts: Date.now(), body: 'from B at the same time' });
  assert.equal((await c.waitFor((e) => e.id === idA)).body, 'from A at the same time');
  assert.equal((await c.waitFor((e) => e.id === idB)).body, 'from B at the same time');
});

test('a silent phone and a joining phone do not delay other chats (< 1 s)', async () => {
  await phone('quiet_a'); // connected, never sends
  const b = await phone('quiet_b');
  const c = await phone('quiet_c');

  const joining = phone('quiet_laptop'); // joins while B and C chat
  const start = Date.now();
  const sent = await b.chat('quiet_c', 'still fast?');
  await c.waitFor((e) => e.id === sent.id);
  await joining;
  assert.ok(Date.now() - start < 1000);
});

test('a phone that disappears abruptly does not disturb the others, and the count goes down', async () => {
  const a = await phone('drop_a');
  const b = await phone('drop_b');
  const c = await phone('drop_c');
  const countBefore = (await health()).activeConnections;

  a.ws.terminate(); // like closing the tab: no clean goodbye
  const sent = await b.chat('drop_c', 'we are fine');
  await c.waitFor((e) => e.id === sent.id);
  assert.ok(await eventually(async () => (await health()).activeConnections === countBefore - 1));
});

test('heartbeat removes a phone that stops answering (airplane mode) within the timeout', async () => {
  // autoPong:false = the client ignores our pings, exactly like a phone in airplane mode.
  await phone('ghost', { autoPong: false });
  assert.ok((await health()).onlineUsers.includes('ghost'));
  // timeout 400 ms + interval 100 ms in the test config -> gone within ~0.5 s
  assert.ok(await eventually(async () => !(await health()).onlineUsers.includes('ghost'), 1500));
});

test('offline phone gets the missed messages after reconnecting (SYNC), each exactly once', async () => {
  const a = await phone('sync_a');
  let b = await phone('sync_b');
  const first = await a.chat('sync_b', '0');
  await b.waitFor((e) => e.id === first.id);
  const lastSeq = Math.max(...b.delivered().map((e) => e.seq));

  b.ws.terminate(); // B goes offline
  await eventually(async () => !(await health()).onlineUsers.includes('sync_b'));
  for (const body of ['1', '2', '3']) await a.chat('sync_b', body);

  b = await phone('sync_b', { lastSeq }); // B comes back and asks for what it missed
  assert.ok(await eventually(() => b.delivered().length >= 3));
  await sleep(100);
  assert.deepEqual(
    b.delivered().map((e) => e.body),
    ['1', '2', '3']
  );
});

test('a re-sent message (same id, lost ACK) is ACKed again but delivered only once', async () => {
  const a = await phone('dup_a');
  const b = await phone('dup_b');
  const id = newId();
  const env = { type: 'MSG', id, to: 'dup_b', ts: Date.now(), body: 'only once' };
  a.send(env);
  a.send(env);
  assert.ok(await eventually(() => a.inbox.filter((e) => e.type === 'ACK' && e.id === id).length === 2));
  await sleep(100);
  assert.equal(b.delivered().filter((e) => e.id === id).length, 1);
});

test('the same user on two devices: both receive, and the sender\'s other device sees its own message', async () => {
  const a = await phone('multi_a');
  const b1 = await phone('multi_b');
  const b2 = await phone('multi_b'); // second device of the same user
  const sent = await a.chat('multi_b', 'to both of your devices');
  await b1.waitFor((e) => e.id === sent.id);
  await b2.waitFor((e) => e.id === sent.id);

  const reply = await b1.chat('multi_a', 'sent from device 1');
  await b2.waitFor((e) => e.id === reply.id); // device 2 shows it in the chat log too
});

test('bad input gets an ERROR reply and never crashes the server', async () => {
  const a = await phone('bad_a');
  const b = await phone('bad_b');

  a.sendRaw('this is not json');
  await a.waitFor((e) => e.type === 'ERROR' && e.code === 'BAD_JSON');
  a.sendRaw(JSON.stringify({ v: 1, type: 'MSG', id: newId(), to: 'bad_b', body: '' }));
  await a.waitFor((e) => e.type === 'ERROR' && e.code === 'BAD_FORMAT');
  a.sendRaw(JSON.stringify({ v: 1, type: 'DELIVER', id: newId() })); // server-only type
  await a.waitFor((e) => e.type === 'ERROR' && e.code === 'UNKNOWN_TYPE');
  a.ws.send(Buffer.from([1, 2, 3]), { binary: true });
  await a.waitFor((e) => e.type === 'ERROR' && e.code === 'BINARY_NOT_SUPPORTED');

  const stranger = await phone('nobody', { skipHello: true });
  stranger.send({ type: 'MSG', id: newId(), to: 'bad_b', body: 'who am I?' });
  await stranger.waitFor((e) => e.type === 'ERROR' && e.code === 'NOT_IDENTIFIED');

  // The connection and the server still work afterwards.
  const sent = await a.chat('bad_b', 'still alive');
  await b.waitFor((e) => e.id === sent.id);
});

test('a client cannot fake the sender: "from" always comes from the session', async () => {
  const a = await phone('spoof_a');
  const b = await phone('spoof_b');
  const id = newId();
  a.send({ type: 'MSG', id, to: 'spoof_b', from: 'someone_else', ts: Date.now(), body: 'hi' });
  const got = await b.waitFor((e) => e.id === id);
  assert.equal(got.from, 'spoof_a');
});

test('/config tells the client which protocol is active', async () => {
  const res = await fetch(`http://127.0.0.1:${server.port}/config`);
  const cfg = await res.json();
  assert.equal(cfg.protocol, 'ws');
  assert.equal(cfg.wsPath, '/ws');
});
