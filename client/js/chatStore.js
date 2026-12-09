/**
 * chatStore.js
 * Owner: Student 3 (client app)
 *
 * The app's data model: one separate chat log per conversation.
 * No DOM code here, so it is unit-tested in Node (server/test/chatStore.test.js).
 *
 * Conversation keys:
 *   "u:<username>"  one-to-one chat with that user
 *   "g:<groupId>"   group chat
 * A message with a `group` field ALWAYS goes to its group's log, and a
 * message with `to` goes to the one-to-one log of the other person, so group
 * messages can never appear in a one-to-one chat (rubric: distinct chat logs,
 * group chat check 3).
 *
 * Message status: 'pending' (sent, no ACK yet) -> 'sent' (ACK: stored on the
 * server) or 'failed' (refused by the server).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChatStore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  class ChatStore {
    constructor(me) {
      this.me = me;
      this.conversations = new Map(); // key -> { key, kind, peer, messages: [], unread, lastActivity }
      this.byId = new Map(); // message id -> message (each id is stored once)
    }

    static keyOf(kind, peer) {
      return (kind === 'group' ? 'g:' : 'u:') + peer;
    }

    /** Which chat log a message belongs to. */
    keyFor(msg) {
      if (msg.group) return ChatStore.keyOf('group', msg.group);
      const other = msg.from === this.me ? msg.to : msg.from;
      return ChatStore.keyOf('user', other);
    }

    /** Returns the conversation, creating an empty one if needed. */
    open(kind, peer) {
      const key = ChatStore.keyOf(kind, peer);
      if (!this.conversations.has(key)) {
        this.conversations.set(key, { key, kind, peer, messages: [], unread: 0, lastActivity: 0 });
      }
      return this.conversations.get(key);
    }

    _insert(conv, msg) {
      // Keep messages ordered by the server's seq; pending ones (no seq yet) stay at the end.
      const list = conv.messages;
      let i = list.length;
      if (msg.seq) {
        while (i > 0 && (!list[i - 1].seq || list[i - 1].seq > msg.seq)) i -= 1;
      }
      list.splice(i, 0, msg);
      conv.lastActivity = Math.max(conv.lastActivity, msg.ts || Date.now());
    }

    /**
     * A DELIVER from the server (live or replayed).
     * @returns {{key:string, added:boolean}} added=false for a duplicate
     */
    addIncoming(env, { activeKey } = {}) {
      const key = this.keyFor(env);
      const existing = this.byId.get(env.id);
      if (existing) {
        // Our own message coming back on another path: just confirm it.
        if (env.seq && !existing.seq) this.markSent(env.id, env.seq);
        return { key, added: false };
      }
      const conv = env.group ? this.open('group', env.group) : this.open('user', key.slice(2));
      const msg = {
        id: env.id,
        seq: env.seq,
        from: env.from,
        to: env.to,
        group: env.group,
        ts: env.ts,
        body: env.body,
        mine: env.from === this.me,
        status: 'sent',
      };
      this.byId.set(msg.id, msg);
      this._insert(conv, msg);
      if (!msg.mine && key !== activeKey) conv.unread += 1;
      return { key, added: true };
    }

    /** A message I just sent (before its ACK). */
    addOwn({ id, to, group, body, ts }) {
      const conv = group ? this.open('group', group) : this.open('user', to);
      const msg = { id, seq: null, from: this.me, to, group, ts: ts || Date.now(), body, mine: true, status: 'pending' };
      this.byId.set(id, msg);
      this._insert(conv, msg);
      return conv.key;
    }

    /** ACK received: the server stored it with this seq. Returns the conversation key. */
    markSent(id, seq) {
      const msg = this.byId.get(id);
      if (!msg) return null;
      msg.status = 'sent';
      if (seq && !msg.seq) {
        msg.seq = seq;
        const conv = this.conversations.get(this.keyFor(msg));
        conv.messages.splice(conv.messages.indexOf(msg), 1);
        this._insert(conv, msg);
      }
      return this.keyFor(msg);
    }

    markFailed(id, reason) {
      const msg = this.byId.get(id);
      if (!msg) return null;
      msg.status = 'failed';
      msg.error = reason;
      return this.keyFor(msg);
    }

    markRead(key) {
      const conv = this.conversations.get(key);
      if (conv) conv.unread = 0;
    }

    get(key) {
      return this.conversations.get(key) || null;
    }

    /** Conversations, most recent activity first. */
    list() {
      return [...this.conversations.values()].sort((a, b) => b.lastActivity - a.lastActivity || a.peer.localeCompare(b.peer));
    }
  }

  return ChatStore;
});
