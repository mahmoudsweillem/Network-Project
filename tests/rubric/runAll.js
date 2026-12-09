#!/usr/bin/env node
/**
 * runAll.js - runs the TA's evaluation steps against a running server
 * Owner: Student 2 (testing lead)
 *
 * Usage (server already running in another terminal):
 *   node tests/rubric/runAll.js                              # http://localhost:3000
 *   node tests/rubric/runAll.js --url=http://192.168.1.20:3000
 *
 * It uses 4-5 virtual phones (the real client library) over whatever protocol
 * the server runs (A or B, read from /config) and prints PASS/FAIL per rubric
 * item, copying the TA's steps from the grading rubric. Run it after every
 * merge, once per protocol. A green run does NOT replace the real-phone test
 * on the hotspot: airplane mode, auto-lock and client isolation only show up
 * on real devices.
 */
const { connectPhone, eventually, sleep } = require('../lib/testPhone');

const arg = (name, fallback) => {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : fallback;
};
const BASE = arg('url', 'http://localhost:3000').replace(/\/+$/, '');
const PASSWORD = arg('password', 'Test-1234');
const RUN = Math.random().toString(36).slice(2, 6); // fresh usernames each run
const name = (n) => `t${RUN}_${n}`;

const results = [];
const phones = [];

async function phone(n) {
  const p = await connectPhone(BASE, name(n), { password: PASSWORD });
  phones.push(p);
  return p;
}
async function health() {
  return (await fetch(`${BASE}/health`)).json();
}
const bodiesFrom = (p, from) => p.inbox.filter((m) => !from || m.from === name(from)).map((m) => m.body);

/** Checks numbered messages for gaps and repeats. */
function gapsAndRepeats(numbers, expectedCount) {
  const seen = new Map();
  for (const n of numbers) seen.set(n, (seen.get(n) || 0) + 1);
  const gaps = [];
  for (let i = 1; i <= expectedCount; i++) if (!seen.has(i)) gaps.push(i);
  const repeats = [...seen].filter(([, c]) => c > 1).map(([n]) => n);
  return { gaps, repeats };
}

async function check(item, fn) {
  const start = Date.now();
  try {
    const detail = await fn();
    results.push({ item, ok: true, detail: detail || '', ms: Date.now() - start });
  } catch (err) {
    results.push({ item, ok: false, detail: err.message, ms: Date.now() - start });
  }
}
function expect(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const cfg = await (await fetch(`${BASE}/config`)).json();
  console.log(`\nRubric run ${RUN} against ${BASE}  (Protocol ${cfg.protocol === 'ws' ? 'A: WebSocket' : 'B: HTTP long-polling'})\n`);

  let A;
  let B;
  let C;
  let D;

  await check('All clients connect (active-connection count)', async () => {
    const before = (await health()).activeConnections;
    [A, B, C, D] = await Promise.all(['a', 'b', 'c', 'd'].map(phone));
    const after = (await health()).activeConnections;
    expect(after >= before + 4, `count went ${before} -> ${after}, expected +4`);
    D.stop();
    D = await phone('d'); // close the app and join again
    return `4 phones online, count ${before} -> ${after}; one phone rejoined`;
  });

  await check('Bi-directional: message around the circle, each < 1 s', async () => {
    const ring = [A, B, C, D];
    const names = ['a', 'b', 'c', 'd'];
    let slowest = 0;
    for (let i = 0; i < 4; i++) {
      const to = names[(i + 1) % 4];
      const t0 = Date.now();
      ring[i].send({ to: name(to), body: `circle from ${names[i]}` });
      expect(await eventually(() => bodiesFrom(ring[(i + 1) % 4], names[i]).includes(`circle from ${names[i]}`), 1000), `${names[i]} -> ${to} took over 1 s`);
      slowest = Math.max(slowest, Date.now() - t0);
    }
    return `slowest hop ${slowest} ms`;
  });

  await check('Bi-directional: B<->C conversation is not shown on A or D', async () => {
    B.send({ to: name('c'), body: 'private 1' });
    expect(await eventually(() => bodiesFrom(C, 'b').includes('private 1')), 'C did not get it');
    C.send({ to: name('b'), body: 'private reply' });
    expect(await eventually(() => bodiesFrom(B, 'c').includes('private reply')), 'B did not get the reply');
    B.send({ to: name('c'), body: 'private 2' });
    expect(await eventually(() => bodiesFrom(C, 'b').includes('private 2')), 'C did not get the 2nd');
    await sleep(200);
    const leak = [...A.inbox, ...D.inbox].filter((m) => m.body.startsWith('private'));
    expect(leak.length === 0, `${leak.length} private message(s) shown on A/D`);
  });

  await check('Encapsulation: special characters arrive exactly as typed', async () => {
    const text =
      'مرحبا بالجميع "double" \'single\' {braces} [x] |pipe| \\backslash\\ literal \\n and \\t\nsecond line\n\tthird line';
    A.send({ to: name('b'), body: text });
    expect(await eventually(() => bodiesFrom(B, 'a').includes(text)), 'the text arrived changed or not at all');
  });

  await check('Encapsulation: quick messages arrive one by one (none merged/split)', async () => {
    const sent = ['first', 'second {x}', 'third|fourth'];
    for (const s of sent) A.send({ to: name('c'), body: s });
    expect(await eventually(() => bodiesFrom(C, 'a').length >= 3), 'not all arrived');
    await sleep(150);
    // A merged or split message would not match any sent text exactly.
    const got = bodiesFrom(C, 'a');
    expect(JSON.stringify(got) === JSON.stringify(sent), `got ${JSON.stringify(got)}`);
  });

  await check('No loss / no duplication, scenario A: all online, numbered 1..30', async () => {
    const before = A.inbox.length;
    for (let i = 1; i <= 30; i++) B.send({ to: name('a'), body: `#${i}` });
    await eventually(() => A.inbox.length - before >= 30, 4000);
    await sleep(300);
    const nums = bodiesFrom(A, 'b').filter((b) => /^#\d+$/.test(b)).map((b) => Number(b.slice(1)));
    const { gaps, repeats } = gapsAndRepeats(nums, 30);
    expect(gaps.length === 0, `gaps: ${gaps.join(',')}`);
    expect(repeats.length === 0, `repeats: ${repeats.join(',')}`);
    expect(nums.every((n, i) => n === i + 1), 'out of order');
    return '30/30, in order';
  });

  await check('Offline sync + scenario B: recipient offline, numbered 1..5, back online', async () => {
    D.stop(); // D goes offline
    await sleep(300);
    for (let i = 1; i <= 5; i++) A.send({ to: name('d'), body: `off-${i}` });
    expect(await eventually(() => A.pending.size === 0, 3000), 'A did not get its ACKs');
    const t0 = Date.now();
    await D.start(); // network back; nobody touches the app
    expect(await eventually(() => bodiesFrom(D, 'a').filter((b) => b.startsWith('off-')).length >= 5, 5000), 'missed messages did not arrive');
    const appeared = Date.now() - t0;
    await sleep(300);
    const nums = bodiesFrom(D, 'a').filter((b) => b.startsWith('off-')).map((b) => Number(b.slice(4)));
    const { gaps, repeats } = gapsAndRepeats(nums, 5);
    expect(gaps.length === 0 && repeats.length === 0, `gaps ${gaps} repeats ${repeats}`);
    return `5/5 appeared ${appeared} ms after reconnecting`;
  });

  await check('No duplication: a re-sent message (same id) shows once', async () => {
    const id = A.constructor.newId();
    const env = { type: 'MSG', id, to: name('c'), ts: Date.now(), body: 'resent' };
    A.sendEnvelope(env);
    A.sendEnvelope(env);
    await sleep(400);
    const n = C.inbox.filter((m) => m.id === id).length;
    expect(n === 1, `shown ${n} times`);
  });

  await check('Simultaneous: two phones send at the same moment, both arrive', async () => {
    A.send({ to: name('c'), body: 'same-moment A' });
    B.send({ to: name('c'), body: 'same-moment B' });
    expect(
      await eventually(() => C.inbox.some((m) => m.body === 'same-moment A') && C.inbox.some((m) => m.body === 'same-moment B')),
      'one message is missing'
    );
  });

  await check('Simultaneous: silent phone + joining device do not delay a chat (< 1 s)', async () => {
    const joining = phone('laptop'); // joins while B and C chat; A stays silent
    const t0 = Date.now();
    B.send({ to: name('c'), body: 'while someone joins' });
    expect(await eventually(() => bodiesFrom(C, 'b').includes('while someone joins'), 1000), 'over 1 s');
    const ms = Date.now() - t0;
    await joining;
    return `${ms} ms`;
  });

  await check('Graceful close: one phone leaves, others keep chatting, count drops < 10 s', async () => {
    const before = (await health()).activeConnections;
    D.stop();
    B.send({ to: name('c'), body: 'after D left' });
    expect(await eventually(() => bodiesFrom(C, 'b').includes('after D left')), 'chat broke');
    const t0 = Date.now();
    expect(await eventually(async () => (await health()).activeConnections <= before - 1, 10000), 'count did not drop');
    return `count dropped after ${Date.now() - t0} ms`;
  });

  // ---- Report ----------------------------------------------------------------
  const width = Math.max(...results.map((r) => r.item.length));
  for (const r of results) {
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.item.padEnd(width)}  ${r.detail}`);
  }
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed` + (failed ? '  <-- fix before the evaluation' : ''));
  for (const p of phones) p.stop();
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(`Could not run: ${err.message}\nIs the server running at ${BASE}?`);
  process.exit(2);
});
