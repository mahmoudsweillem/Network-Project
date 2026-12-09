/**
 * chatStore.test.js - the app's chat logs (Student 3)
 * Owner: Student 3
 *
 * The UI shows whatever ChatStore holds, so these tests check the rubric's
 * "distinct chat logs for different users" and "group messages never in
 * one-to-one chats" at the data level.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const ChatStore = require('../../client/js/chatStore.js');

const msg = (id, seq, from, to, body, group) => (group ? { id, seq, from, group, ts: seq, body } : { id, seq, from, to, ts: seq, body });

test('each person has a separate chat log', () => {
  const s = new ChatStore('ali');
  s.addIncoming(msg('1', 1, 'mona', 'ali', 'hi from mona'));
  s.addIncoming(msg('2', 2, 'omar', 'ali', 'hi from omar'));
  s.addIncoming(msg('3', 3, 'mona', 'ali', 'again mona'));
  assert.deepEqual(s.get('u:mona').messages.map((m) => m.body), ['hi from mona', 'again mona']);
  assert.deepEqual(s.get('u:omar').messages.map((m) => m.body), ['hi from omar']);
});

test('my own messages go to the chat of the person I wrote to', () => {
  const s = new ChatStore('ali');
  s.addOwn({ id: 'a', to: 'mona', body: 'mine' });
  s.addIncoming(msg('b', 5, 'ali', 'omar', 'from my other phone'));
  assert.equal(s.get('u:mona').messages[0].mine, true);
  assert.equal(s.get('u:omar').messages[0].body, 'from my other phone');
});

test('group messages go to the group log, never to a one-to-one log', () => {
  const s = new ChatStore('omar');
  s.addIncoming(msg('g1', 1, 'ali', undefined, 'to the group', 'g-team'));
  s.addIncoming(msg('p1', 2, 'ali', 'omar', 'just to omar'));
  assert.deepEqual(s.get('g:g-team').messages.map((m) => m.body), ['to the group']);
  assert.deepEqual(s.get('u:ali').messages.map((m) => m.body), ['just to omar']);
});

test('a message delivered twice is shown once', () => {
  const s = new ChatStore('ali');
  assert.equal(s.addIncoming(msg('x', 1, 'mona', 'ali', 'once')).added, true);
  assert.equal(s.addIncoming(msg('x', 1, 'mona', 'ali', 'once')).added, false);
  assert.equal(s.get('u:mona').messages.length, 1);
});

test('pending -> sent on ACK; messages are ordered by the server seq', () => {
  const s = new ChatStore('ali');
  s.addIncoming(msg('m5', 5, 'mona', 'ali', 'five'));
  s.addOwn({ id: 'mine', to: 'mona', body: 'my reply' });
  assert.equal(s.get('u:mona').messages[1].status, 'pending');
  s.addIncoming(msg('m7', 7, 'mona', 'ali', 'seven'));
  s.markSent('mine', 6);
  assert.deepEqual(s.get('u:mona').messages.map((m) => m.body), ['five', 'my reply', 'seven']);
  assert.equal(s.get('u:mona').messages[1].status, 'sent');
});

test('unread counter: counts messages in chats that are not open', () => {
  const s = new ChatStore('ali');
  s.addIncoming(msg('1', 1, 'mona', 'ali', 'a'), { activeKey: 'u:omar' });
  s.addIncoming(msg('2', 2, 'mona', 'ali', 'b'), { activeKey: 'u:omar' });
  s.addIncoming(msg('3', 3, 'omar', 'ali', 'c'), { activeKey: 'u:omar' });
  assert.equal(s.get('u:mona').unread, 2);
  assert.equal(s.get('u:omar').unread, 0);
  s.markRead('u:mona');
  assert.equal(s.get('u:mona').unread, 0);
});

test('text is stored exactly as received', () => {
  const s = new ChatStore('ali');
  const body = 'مرحبا "q" {b} |p| \\ \\n \\t\nline2\tTab';
  s.addIncoming(msg('t', 1, 'mona', 'ali', body));
  assert.equal(s.get('u:mona').messages[0].body, body);
});
