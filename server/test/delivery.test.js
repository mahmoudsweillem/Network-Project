/**
 * delivery.test.js - unit tests for the delivery service and message store
 * Owner: Student 2
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createDeliveryService } = require('../src/delivery/deliveryService');

const silent = { info() {}, warn() {}, error() {}, debug() {} };

function freshDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'chat-delivery-'));
}

async function service(dataDir, extra = {}) {
  return createDeliveryService({ config: { dataDir, messageStore: 'journal' }, log: silent, ...extra });
}

function draft(id, from, to, body = 'x') {
  return { id, from, to, ts: Date.now(), body };
}

test('sequence numbers start at 1 and increase by one', async () => {
  const d = await service(freshDir());
  const a = await d.accept(draft('id-000001', 'ali', 'mona'));
  const b = await d.accept(draft('id-000002', 'mona', 'ali'));
  assert.equal(a.message.seq, 1);
  assert.equal(b.message.seq, 2);
  assert.deepEqual(a.recipients, ['mona']);
});

test('a re-sent id is reported as a duplicate with the same seq (no duplication)', async () => {
  const d = await service(freshDir());
  const first = await d.accept(draft('id-dup0001', 'ali', 'mona', 'once'));
  const again = await d.accept(draft('id-dup0001', 'ali', 'mona', 'once'));
  assert.equal(again.duplicate, true);
  assert.equal(again.message.seq, first.message.seq);
  assert.equal((await d.since('mona', 0)).length, 1);
});

test('the same id from a different sender is refused', async () => {
  const d = await service(freshDir());
  await d.accept(draft('id-shared1', 'ali', 'mona'));
  const other = await d.accept(draft('id-shared1', 'omar', 'mona'));
  assert.ok(other.error);
});

test('since() returns only the user\'s messages after lastSeq, in order', async () => {
  const d = await service(freshDir());
  await d.accept(draft('id-s000001', 'ali', 'mona', '1'));
  await d.accept(draft('id-s000002', 'ali', 'omar', 'not for mona'));
  await d.accept(draft('id-s000003', 'mona', 'ali', '2'));
  await d.accept(draft('id-s000004', 'ali', 'mona', '3'));
  assert.deepEqual((await d.since('mona', 0)).map((m) => m.body), ['1', '2', '3']);
  assert.deepEqual((await d.since('mona', 3)).map((m) => m.body), ['3']);
  assert.deepEqual((await d.since('omar', 0)).map((m) => m.body), ['not for mona']);
});

test('concurrent accepts never share a seq', async () => {
  const d = await service(freshDir());
  const results = await Promise.all(
    Array.from({ length: 100 }, (_, i) => d.accept(draft(`id-c${String(i).padStart(6, '0')}`, 'ali', 'mona', String(i))))
  );
  const seqs = results.map((r) => r.message.seq).sort((a, b) => a - b);
  assert.deepEqual(seqs, Array.from({ length: 100 }, (_, i) => i + 1));
});

test('messages survive a server restart, and seq continues after the last one', async () => {
  const dir = freshDir();
  const d1 = await service(dir);
  await d1.accept(draft('id-r000001', 'ali', 'mona', 'before restart 1'));
  await d1.accept(draft('id-r000002', 'ali', 'mona', 'before restart 2'));
  d1.store.close();

  const d2 = await service(dir); // "restart"
  assert.deepEqual((await d2.since('mona', 0)).map((m) => m.body), ['before restart 1', 'before restart 2']);
  const next = await d2.accept(draft('id-r000003', 'ali', 'mona'));
  assert.equal(next.message.seq, 3);
  assert.equal((await d2.accept(draft('id-r000001', 'ali', 'mona'))).duplicate, true);
});

test('a half-written last line (crash during a write) is skipped on start-up', async () => {
  const dir = freshDir();
  const d1 = await service(dir);
  await d1.accept(draft('id-h000001', 'ali', 'mona', 'safe'));
  d1.store.close();
  fs.appendFileSync(path.join(dir, 'messages.jsonl'), '{"message":{"id":"id-h0000');
  const d2 = await service(dir);
  assert.deepEqual((await d2.since('mona', 0)).map((m) => m.body), ['safe']);
});

test('group messages go to every member except the sender; non-members are refused', async () => {
  const groups = {
    async membersOf(g) {
      return g === 'team' ? ['ali', 'mona', 'omar'] : null;
    },
  };
  const ctx = { config: { dataDir: freshDir(), messageStore: 'journal' }, log: silent };
  const d = await createDeliveryService(ctx);
  ctx.groups = groups; // what Student 4's groups module provides

  const ok = await d.accept({ id: 'id-g000001', from: 'ali', group: 'team', ts: 1, body: 'hi team' });
  assert.deepEqual(ok.recipients.sort(), ['mona', 'omar']);
  assert.equal(ok.message.group, 'team');
  assert.equal(ok.message.to, undefined);
  assert.equal((await d.since('omar', 0)).length, 1);

  assert.ok((await d.accept({ id: 'id-g000002', from: 'sara', group: 'team', ts: 1, body: 'x' })).error);
  assert.ok((await d.accept({ id: 'id-g000003', from: 'ali', group: 'nope', ts: 1, body: 'x' })).error);
});

test('with registration, messages to unknown users are refused', async () => {
  const ctx = {
    config: { dataDir: freshDir(), messageStore: 'journal' },
    log: silent,
    auth: { userExists: async (u) => u === 'mona' },
  };
  const d = await createDeliveryService(ctx);
  assert.ok(!(await d.accept(draft('id-u000001', 'ali', 'mona'))).error);
  assert.equal((await d.accept(draft('id-u000002', 'ali', 'ghost'))).error.code, 'UNKNOWN_RECIPIENT');
});
