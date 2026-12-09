/**
 * groups.test.js - group chat (Student 4's feature 2), on both protocols
 * Owner: Student 4
 *
 * Copies the TA's three checks for "Group chat":
 *   1. a group with at least 3 members: every member gets the message
 *   2. a member offline while the group chats gets every missed group message exactly once
 *   3. group messages never appear in one-to-one chats
 */
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startServer } = require('../src/index');
const ChatProtoClient = require('../../client/tools/chatproto-client.js');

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

const servers = [];
const clients = [];
after(async () => {
  for (const c of clients) c.stop();
  for (const s of servers) await s.close();
});

for (const protocol of ['ws', 'http']) {
  test(`group chat checks 1-3 over Protocol ${protocol === 'ws' ? 'A' : 'B'}`, async () => {
    const server = await startServer({
      port: 0,
      host: '127.0.0.1',
      protocol,
      logLevel: 'silent',
      pollHoldMs: 500,
      dataDir: fs.mkdtempSync(path.join(os.tmpdir(), `chat-groups-${protocol}-`)),
    });
    servers.push(server);
    const base = `http://127.0.0.1:${server.port}`;
    const post = async (p, body, token) => {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(base + p, { method: 'POST', headers, body: JSON.stringify(body) });
      return { status: res.status, body: await res.json().catch(() => ({})) };
    };

    const tokens = {};
    for (const u of ['ali', 'mona', 'omar', 'sara']) {
      await post('/register', { user: u, password: 'pw-' + u });
      tokens[u] = (await post('/login', { user: u, password: 'pw-' + u })).body.token;
    }
    const phone = async (u) => {
      const c = new ChatProtoClient({ user: u, token: tokens[u], protocol, baseUrl: base, WebSocket: WebSocketImpl });
      c.inbox = [];
      c.errors = [];
      c.on('message', (m) => c.inbox.push(m));
      c.on('error', (e) => c.errors.push(e));
      clients.push(c);
      await c.start();
      assert.ok(await eventually(() => c.status === 'online'));
      await sleep(80);
      return c;
    };

    // Create the group (ali + mona + omar); sara is not a member.
    const created = await post('/groups', { name: 'Team 65', members: ['mona', 'omar'] }, tokens.ali);
    assert.equal(created.status, 201);
    const g = created.body.id;
    assert.deepEqual(created.body.members, ['ali', 'mona', 'omar']);
    assert.equal((await post('/groups', { name: 'x', members: ['nobody'] }, tokens.ali)).status, 400);
    assert.equal((await post('/groups', { name: 'x', members: ['mona'] })).status, 401, 'login required');
    const listed = await (await fetch(`${base}/groups`, { headers: { Authorization: `Bearer ${tokens.omar}` } })).json();
    assert.equal(listed.groups[0].id, g);

    const ali = await phone('ali');
    const mona = await phone('mona');
    let omar = await phone('omar');
    const sara = await phone('sara');

    // Check 1: every member gets it, a non-member does not.
    ali.send({ group: g, body: 'hello team' });
    assert.ok(await eventually(() => mona.inbox.some((m) => m.body === 'hello team') && omar.inbox.some((m) => m.body === 'hello team')));
    assert.equal(mona.inbox.find((m) => m.body === 'hello team').group, g);
    await sleep(100);
    assert.equal(sara.inbox.length, 0);

    // Non-members cannot post into the group.
    sara.send({ group: g, body: 'let me in' });
    assert.ok(await eventually(() => sara.errors.some((e) => e.code === 'UNKNOWN_RECIPIENT')));

    // Check 2: omar offline, the group keeps talking, omar comes back.
    omar.stop();
    ali.send({ group: g, body: 'g1' });
    mona.send({ group: g, body: 'g2' });
    ali.send({ group: g, body: 'g3' });
    assert.ok(await eventually(() => ali.pending.size === 0 && mona.pending.size === 0));
    await omar.start();
    assert.ok(await eventually(() => omar.inbox.filter((m) => /^g\d$/.test(m.body)).length >= 3, 4000));
    await sleep(200);
    const missed = omar.inbox.filter((m) => /^g\d$/.test(m.body));
    // Each exactly once. (ali and mona sent at the same moment, so g2/g3 can be
    // stored in either order; the replay always follows the server's seq order.)
    assert.deepEqual(missed.map((m) => m.body).sort(), ['g1', 'g2', 'g3']);
    assert.deepEqual(missed.map((m) => m.seq), [...missed.map((m) => m.seq)].sort((a, b) => a - b));
    assert.ok(missed.map((m) => m.body).indexOf('g1') < missed.map((m) => m.body).indexOf('g3'), "ali's own order is kept");

    // Check 3: group messages carry `group`, one-to-one messages carry `to`;
    // the app files them under different chat logs.
    mona.send({ to: 'omar', body: 'private to omar' });
    assert.ok(await eventually(() => omar.inbox.some((m) => m.body === 'private to omar')));
    const privateMsg = omar.inbox.find((m) => m.body === 'private to omar');
    assert.equal(privateMsg.group, undefined);
    assert.equal(privateMsg.to, 'omar');
    assert.ok(omar.inbox.filter((m) => m.body.startsWith('g') || m.body === 'hello team').every((m) => m.group === g));

    for (const c of [ali, mona, omar, sara]) c.stop();
  });
}
