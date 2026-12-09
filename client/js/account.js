/**
 * account.js
 * Owner: Student 4 (registration)
 *
 * Talks to the server's account routes (server/src/features/auth.js) and
 * remembers the login on this device so the app reconnects by itself.
 *
 *   await Account.isEnabled()          -> false if the server has no registration (open mode)
 *   await Account.register(user, pw)
 *   await Account.login(user, pw)      -> { user, token }
 *   Account.save(session) / Account.load() / Account.clear()
 *   await Account.logout(token)
 *   await Account.listUsers(token)     -> [usernames] for the contacts list
 *
 * Loaded as a normal script: defines window.Account.
 */
(function (root) {
  'use strict';

  const STORAGE_KEY = 'csen503-chat-session';

  async function postJson(path, data, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const res = await fetch(path, { method: 'POST', headers, body: JSON.stringify(data || {}) });
    let body = {};
    try {
      body = await res.json();
    } catch (e) {
      /* 204 or not JSON */
    }
    return { status: res.status, ok: res.ok, body };
  }

  const Account = {
    /** Registration exists if /login answers anything but 404. */
    async isEnabled() {
      const res = await postJson('/login', {});
      return res.status !== 404;
    },

    async register(user, password) {
      const res = await postJson('/register', { user, password });
      if (!res.ok) throw new Error(res.body.error || 'registration failed');
      return res.body;
    },

    async login(user, password) {
      const res = await postJson('/login', { user, password });
      if (!res.ok) throw new Error(res.body.error || 'login failed');
      return { user: res.body.user, token: res.body.token };
    },

    async logout(token) {
      if (token) await postJson('/logout', {}, token).catch(() => {});
      Account.clear();
    },

    async listUsers(token) {
      if (!token) return [];
      const res = await fetch('/users', { headers: { Authorization: 'Bearer ' + token } });
      if (!res.ok) return [];
      return (await res.json()).users || [];
    },

    // Storage can be blocked (private mode): the app still works, you just log in again.
    save(session) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
      } catch (e) {
        /* ignore */
      }
    },
    load() {
      try {
        return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      } catch (e) {
        return null;
      }
    },
    clear() {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch (e) {
        /* ignore */
      }
    },
  };

  root.Account = Account;
})(typeof self !== 'undefined' ? self : this);
