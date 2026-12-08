/**
 * envelope.test.js - unit tests for the ChatProto envelope format
 * Owner: Student 1
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const envelope = require('../src/protocols/envelope');

const { parse, serialize, ProtocolError } = envelope;

test('serialize + parse keeps the body byte-for-byte', () => {
  const body = 'سلام "q" {b} |p| \\ \\n \\t\nline2\tTab';
  const wire = serialize({ type: 'MSG', id: 'abcdef12', to: 'sara', ts: 1, body });
  assert.equal(parse(wire).body, body);
});

test('unknown fields are dropped (no fake "from" or "seq")', () => {
  const env = parse(JSON.stringify({ v: 1, type: 'MSG', id: 'abcdef12', to: 'sara', body: 'x', from: 'evil', seq: 99 }));
  assert.equal(env.from, undefined);
  assert.equal(env.seq, undefined);
});

test('Arabic usernames are allowed', () => {
  assert.equal(parse(JSON.stringify({ v: 1, type: 'HELLO', user: 'أحمد' })).user, 'أحمد');
});

test('invalid envelopes throw a ProtocolError with the right code', () => {
  const cases = [
    ['{not json', 'BAD_JSON'],
    ['[]', 'BAD_FORMAT'],
    [JSON.stringify({ v: 2, type: 'PING' }), 'BAD_VERSION'],
    [JSON.stringify({ v: 1, type: 'ACK' }), 'UNKNOWN_TYPE'],
    [JSON.stringify({ v: 1, type: 'HELLO', user: 'has space' }), 'BAD_FORMAT'],
    [JSON.stringify({ v: 1, type: 'MSG', id: 'abcdef12', body: 'x' }), 'BAD_FORMAT'], // no to/group
    [JSON.stringify({ v: 1, type: 'MSG', id: 'abcdef12', to: 'a', group: 'g', body: 'x' }), 'BAD_FORMAT'],
    [JSON.stringify({ v: 1, type: 'MSG', id: 'short', to: 'a', body: 'x' }), 'BAD_FORMAT'],
    [JSON.stringify({ v: 1, type: 'SYNC', lastSeq: -1 }), 'BAD_FORMAT'],
  ];
  for (const [raw, code] of cases) {
    assert.throws(() => parse(raw), (err) => err instanceof ProtocolError && err.code === code, raw);
  }
});

test('a body above the limit is refused with TOO_LARGE', () => {
  const raw = JSON.stringify({ v: 1, type: 'MSG', id: 'abcdef12', to: 'a', body: 'x'.repeat(11) });
  assert.throws(() => parse(raw, { maxBodyChars: 10 }), (err) => err.code === 'TOO_LARGE');
});
