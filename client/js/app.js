/**
 * app.js
 * Owner: Student 3 (client app)
 *
 * Wires the chat app together:
 *   - login screen        Account (Student 4): login/register, or just a username when
 *                         the server has no registration
 *   - connection          ChatProtoClient (Student 2, /tools/chatproto-client.js): picks
 *                         Protocol A or B from /config, reconnects and catches up
 *                         by itself (no manual refresh, ever)
 *   - data                ChatStore: one chat log per person / group
 *   - screens             ChatUI: list of chats + one open chat; on a phone
 *                         the list and the chat are two screens with a back button
 *   - groups              Groups (Student 4): "New group" pop-up, group list
 *
 * Rubric: "A responsive, functional, and clean user interface displaying
 * distinct chat logs for different users"; "Instant synchronization" (the
 * missed messages appear without touching the app).
 */
(function () {
  'use strict';

  // Until Student 4's account.js / groups.js are merged, run without accounts or groups.
  const Account = window.Account || {
    isEnabled: async () => false,
    login: async (user) => ({ user }),
    register: async () => {},
    logout: async () => {},
    listUsers: async () => [],
    save() {},
    load: () => null,
    clear() {},
  };
  const Groups = window.Groups || { list: async () => [], openCreateDialog() {} };

  const $ = (id) => document.getElementById(id);
  const state = {
    session: null, // { user, token }
    authEnabled: false,
    chat: null,
    store: null,
    users: [],
    groups: new Map(), // id -> { id, name, members }
    activeKey: null,
  };

  // ---- Login ------------------------------------------------------------------

  function showLogin(message) {
    $('app').hidden = true;
    $('login').hidden = false;
    $('password-row').hidden = !state.authEnabled;
    $('register').hidden = !state.authEnabled;
    $('login-note').textContent = state.authEnabled ? '' : 'This server has no accounts: just pick a username.';
    $('login-error').textContent = message || '';
  }

  async function doLogin(register) {
    const user = $('username').value.trim();
    const password = $('password').value;
    $('login-error').textContent = '';
    if (!user) return ($('login-error').textContent = 'Enter a username.');
    try {
      let session = { user };
      if (state.authEnabled) {
        if (register) await Account.register(user, password);
        session = await Account.login(user, password);
      }
      Account.save(session);
      startApp(session);
    } catch (err) {
      $('login-error').textContent = err.message;
    }
  }

  // ---- Chat -------------------------------------------------------------------

  async function startApp(session) {
    state.session = session;
    state.store = new ChatStore(session.user);
    $('login').hidden = true;
    $('app').hidden = false;
    $('me').textContent = session.user;
    $('new-group').hidden = !state.authEnabled;

    const chat = new ChatProtoClient({ user: session.user, token: session.token });
    state.chat = chat;
    chat.on('status', (s) => ChatUI.renderStatus($('status'), s, chat.protocol));
    chat.on('message', onMessage);
    chat.on('ack', (a) => {
      const key = state.store.markSent(a.id, a.seq);
      if (key === state.activeKey) renderChat();
    });
    chat.on('error', (e) => {
      if (e.code === 'AUTH_FAILED') {
        Account.clear();
        showLogin('Your login expired. Please log in again.');
        return;
      }
      if (e.refId) {
        const key = state.store.markFailed(e.refId, e.message);
        if (key === state.activeKey) renderChat();
      }
      ChatUI.toast(e.message);
    });
    try {
      await chat.start();
    } catch (err) {
      ChatUI.toast('Cannot reach the server: ' + err.message);
    }
    refreshDirectory();
    renderList();
  }

  /** Loads registered users (contacts) and my groups. */
  async function refreshDirectory() {
    const token = state.session.token;
    const [users, groups] = await Promise.all([
      Account.listUsers(token).catch(() => []),
      Groups.list(token).catch(() => []),
    ]);
    state.users = users;
    const list = $('people');
    list.textContent = '';
    for (const u of users.filter((x) => x !== state.session.user)) {
      const option = document.createElement('option');
      option.value = u;
      list.appendChild(option);
    }
    for (const g of groups) {
      state.groups.set(g.id, g);
      state.store.open('group', g.id);
    }
    renderList();
    if (state.activeKey) renderHeader();
  }

  function onMessage(m) {
    const { key, added } = state.store.addIncoming(m, { activeKey: state.activeKey });
    if (m.group && !state.groups.has(m.group)) refreshDirectory(); // added to a new group
    if (!added) return;
    renderList();
    if (key === state.activeKey) renderChat();
  }

  function openChat(key) {
    state.activeKey = key;
    state.store.markRead(key);
    document.body.classList.add('chat-open');
    renderHeader();
    renderChat();
    renderList();
    $('composer-text').focus();
  }

  async function startChatWith(name) {
    const peer = name.trim();
    if (!peer || peer === state.session.user) return;
    if (state.authEnabled && !state.users.includes(peer)) {
      await refreshDirectory(); // they may have registered after we loaded the list
      if (!state.users.includes(peer)) {
        ChatUI.toast(`No user called "${peer}"`);
        return;
      }
    }
    state.store.open('user', peer);
    $('new-chat-name').value = '';
    openChat('u:' + peer);
  }

  function send() {
    const conv = state.store.get(state.activeKey);
    const body = $('composer-text').value;
    if (!conv || body.trim() === '') return; // the text itself is sent exactly as typed
    const target = conv.kind === 'group' ? { group: conv.peer } : { to: conv.peer };
    const id = state.chat.send({ ...target, body });
    state.store.addOwn({ id, ...target, body });
    $('composer-text').value = '';
    renderChat();
    renderList();
  }

  // ---- Rendering --------------------------------------------------------------

  function renderList() {
    ChatUI.renderList($('conversations'), {
      store: state.store,
      groups: state.groups,
      activeKey: state.activeKey,
      onSelect: openChat,
    });
  }

  function renderHeader() {
    const conv = state.store.get(state.activeKey);
    if (!conv) return;
    $('chat-title').textContent = ChatUI.title(conv, state.groups);
    const g = conv.kind === 'group' ? state.groups.get(conv.peer) : null;
    // group id shown for the perf tool (metric 3 sends to a group by id)
    $('chat-subtitle').textContent = g ? `${g.members.join(', ')} · id ${g.id}` : '';
  }

  function renderChat() {
    ChatUI.renderMessages($('messages'), state.store.get(state.activeKey));
  }

  // ---- Events -----------------------------------------------------------------

  $('login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    doLogin(false);
  });
  $('register').addEventListener('click', () => doLogin(true));
  $('composer').addEventListener('submit', (e) => {
    e.preventDefault();
    send();
  });
  // Enter = new line (multi-line messages); Ctrl/Cmd+Enter = send on a keyboard.
  $('composer-text').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      send();
    }
  });
  $('new-chat').addEventListener('submit', (e) => {
    e.preventDefault();
    startChatWith($('new-chat-name').value);
  });
  $('back').addEventListener('click', () => {
    document.body.classList.remove('chat-open');
    state.activeKey = null;
    renderList();
  });
  $('new-group').addEventListener('click', async () => {
    await refreshDirectory(); // include users who registered since we logged in
    Groups.openCreateDialog({
      token: state.session.token,
      me: state.session.user,
      users: state.users,
      onCreated: (g) => {
        state.groups.set(g.id, g);
        state.store.open('group', g.id);
        openChat('g:' + g.id);
      },
    });
  });
  $('logout').addEventListener('click', async () => {
    if (state.chat) state.chat.stop();
    await Account.logout(state.session.token);
    location.reload();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.activeKey && state.store) {
      state.store.markRead(state.activeKey);
      renderList();
    }
  });

  // ---- Start ------------------------------------------------------------------

  (async function init() {
    state.authEnabled = await Account.isEnabled().catch(() => false);
    const saved = Account.load();
    if (saved && saved.user && (!state.authEnabled || saved.token)) startApp(saved);
    else showLogin();
  })();
})();
