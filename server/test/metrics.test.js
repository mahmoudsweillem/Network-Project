/**
 * metrics.test.js - live server metrics (Student 3)
 * Owner: Student 3
 *
 * Copies the TA's check: at least 2 metrics, they update live without a
 * reload, and each reacts correctly when a phone connects/leaves and when
 * messages are sent quickly.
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

let server;
let base;
const clients = [];

before(async () => {
  server = await startServer({
    port: 0,
    host: '127.0.0.1',
    logLevel: 'silent',
    openAuth: true,
    heartbeatIntervalMs: 200,
    heartbeatTimeoutMs: 1000,
    dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'chat-metrics-')),
  });
  base = `http://127.0.0.1:${server.port}`;
});
after(async () => {
  for (const c of clients) c.stop();
  await server.close();
});

async function phone(user) {
  const c = new ChatProtoClient({ user, protocol: 'ws', baseUrl: base, WebSocket: WebSocketImpl });
  clients.push(c);
  c.inbox = [];
  c.on('message', (m) => c.inbox.push(m));
  await c.start();
  while (c.status !== 'online') await sleep(10);
  await sleep(50);
  return c;
}

/** Reads Server-Sent Events from /metrics/stream into an array. */
function openStream() {
  const controller = new AbortController();
  const events = [];
  (async () => {
    try {
      const res = await fetch(`${base}/metrics/stream`, { signal: controller.signal });
      const decoder = new TextDecoder();
      let buffer = '';
      for await (const chunk of res.body) {
        buffer += decoder.decode(chunk, { stream: true });
        let i;
        while ((i = buffer.indexOf('\n\n')) !== -1) {
          const block = buffer.slice(0, i);
          buffer = buffer.slice(i + 2);
          const line = block.split('\n').find((l) => l.startsWith('data: '));
          if (line) events.push(JSON.parse(line.slice(6)));
        }
      }
    } catch {
      /* aborted */
    }
  })();
  return { events, stop: () => controller.abort(), latest: () => events[events.length - 1] };
}

async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(25);
  }
  return false;
}

test('the stream pushes a snapshot immediately and then every second', async () => {
  const s = openStream();
  assert.ok(await until(() => s.events.length >= 1, 1000));
  const first = s.events.length;
  await sleep(2200);
  assert.ok(s.events.length >= first + 2, `only ${s.events.length - first} updates in 2.2 s`);
  s.stop();
});

test('active connections and online users react at once to a phone joining and leaving', async () => {
  const s = openStream();
  await until(() => s.events.length > 0);
  const before = s.latest().activeConnections;
  const p = await phone('metrics_a');
  assert.ok(await until(() => s.latest().activeConnections === before + 1 && s.latest().onlineUsers.includes('metrics_a'), 1500));
  p.stop();
  assert.ok(await until(() => s.latest().activeConnections === before, 1500));
  s.stop();
});

test('a phone that vanishes (no pongs) is removed from the count by the heartbeat', async () => {
  const { WebSocket } = require('ws');
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`, { autoPong: false });
  await new Promise((r) => ws.once('open', r));
  ws.send(JSON.stringify({ v: 1, type: 'HELLO', user: 'metrics_ghost' }));
  await until(async () => (await (await fetch(`${base}/metrics`)).json()).onlineUsers.includes('metrics_ghost'));
  let gone = false;
  const end = Date.now() + 3000;
  while (!gone && Date.now() < end) {
    gone = !(await (await fetch(`${base}/metrics`)).json()).onlineUsers.includes('metrics_ghost');
    await sleep(50);
  }
  assert.ok(gone);
  ws.terminate();
});

test('throughput, traffic, totals and history react to a quick burst of messages', async () => {
  const a = await phone('metrics_b');
  const b = await phone('metrics_c');
  const before = (await (await fetch(`${base}/metrics`)).json()).totals;
  for (let i = 1; i <= 20; i++) a.send({ to: 'metrics_c', body: `burst ${i}` });
  await until(() => b.inbox.length === 20);
  await sleep(1100); // let the current second complete
  const m = await (await fetch(`${base}/metrics`)).json();
  assert.equal(m.totals.messages - before.messages, 20);
  assert.ok(m.totals.deliveries - before.deliveries >= 20);
  assert.ok(m.messagesPerSec > 0, 'messages per second went up');
  assert.ok(m.bytesInPerSec > 0 && m.bytesOutPerSec > 0, 'traffic went up');
  assert.ok(m.history.some((v) => v >= 1));
  assert.ok(m.avgServerDelayMs !== null && m.avgServerDelayMs < 100);
  assert.equal(m.history.length, 59);
});

test('network round-trip time is measured from the WebSocket ping/pong', async () => {
  await phone('metrics_d');
  assert.ok(await until(() => false, 600) === false); // wait for a few heartbeats
  const m = await (await fetch(`${base}/metrics`)).json();
  assert.ok(m.avgRttMs !== null && m.avgRttMs >= 0, `avgRttMs = ${m.avgRttMs}`);
});

test('the dashboard page and the join QR code are served', async () => {
  const page = await fetch(`${base}/dashboard`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /metrics\/stream/);
  const qr = await fetch(`${base}/join.svg`);
  if (qr.status === 200) assert.match(await qr.text(), /^<svg/);
  else assert.equal(qr.status, 404); // no network interface in some CI machines
});
