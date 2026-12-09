/**
 * ui.js
 * Owner: Student 3 (client app)
 *
 * Draws the screens from the ChatStore. Every piece of user text is put on
 * the page with textContent (never innerHTML), and message bubbles use
 * `white-space: pre-wrap` (css/app.css), so Arabic, quotes, braces, |, \,
 * literal \n and \t, and real line breaks are shown exactly as typed.
 *
 * Loaded as a normal script: defines window.ChatUI.
 */
(function (root) {
  'use strict';

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function time(ts) {
    const d = new Date(ts);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  const STATUS_ICON = { pending: '🕓', sent: '✓', failed: '⚠' };

  const ChatUI = {
    /** Display name of a conversation. */
    title(conv, groups) {
      if (conv.kind === 'group') {
        const g = groups.get(conv.peer);
        return g ? g.name : 'Group ' + conv.peer;
      }
      return conv.peer;
    },

    /** The list of chats (left column / first screen on phones). */
    renderList(container, { store, groups, activeKey, onSelect }) {
      container.textContent = '';
      const convs = store.list();
      if (convs.length === 0) {
        container.appendChild(el('p', 'empty', 'No chats yet. Pick a person or create a group.'));
      }
      for (const conv of convs) {
        const item = el('button', 'conv' + (conv.key === activeKey ? ' active' : ''));
        item.type = 'button';
        const avatar = el('span', 'avatar' + (conv.kind === 'group' ? ' group' : ''), conv.kind === 'group' ? '#' : conv.peer.slice(0, 1).toUpperCase());
        const textBox = el('span', 'conv-text');
        textBox.appendChild(el('span', 'conv-name', ChatUI.title(conv, groups)));
        const last = conv.messages[conv.messages.length - 1];
        const preview = last ? (last.mine ? 'You: ' : conv.kind === 'group' ? last.from + ': ' : '') + last.body.split('\n')[0] : 'No messages yet';
        textBox.appendChild(el('span', 'conv-preview', preview));
        item.append(avatar, textBox);
        if (conv.unread) item.appendChild(el('span', 'badge', String(conv.unread)));
        item.onclick = () => onSelect(conv.key);
        container.appendChild(item);
      }
    },

    /** The messages of one conversation. */
    renderMessages(container, conv) {
      const nearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 80;
      container.textContent = '';
      if (!conv || conv.messages.length === 0) {
        container.appendChild(el('p', 'empty', 'Say hello 👋'));
        return;
      }
      for (const m of conv.messages) {
        const bubble = el('div', 'msg ' + (m.mine ? 'mine' : 'theirs') + (m.status === 'failed' ? ' failed' : ''));
        if (conv.kind === 'group' && !m.mine) bubble.appendChild(el('div', 'sender', m.from));
        bubble.appendChild(el('div', 'body', m.body));
        const meta = el('div', 'meta', time(m.ts) + (m.mine ? ' ' + STATUS_ICON[m.status] : ''));
        if (m.status === 'failed') meta.title = m.error || 'not delivered';
        bubble.appendChild(meta);
        container.appendChild(bubble);
      }
      if (nearBottom || conv.messages[conv.messages.length - 1].mine) container.scrollTop = container.scrollHeight;
    },

    /** Connection status in the header: connecting / online / offline. */
    renderStatus(node, status, protocol) {
      const label = { idle: 'starting', connecting: 'connecting…', online: 'online', offline: 'offline – reconnecting', stopped: 'logged out' }[status] || status;
      node.className = 'status ' + status;
      node.textContent = label + (protocol ? ' · Protocol ' + (protocol === 'ws' ? 'A' : 'B') : '');
    },

    toast(text) {
      const t = el('div', 'toast', text);
      document.body.appendChild(t);
      setTimeout(() => t.remove(), 3500);
    },
  };

  root.ChatUI = ChatUI;
})(typeof self !== 'undefined' ? self : this);
