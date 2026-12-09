/**
 * groups.js
 * Owner: Student 4 (group chat)
 *
 * Client side of group chat (server: server/src/features/groups.js):
 *
 *   await Groups.list(token)                     -> [{ id, name, members }]
 *   await Groups.create(token, name, members)    -> { id, name, members }
 *   Groups.openCreateDialog({ token, me, users, onCreated })  "New group" pop-up
 *
 * Loaded as a normal script: defines window.Groups.
 */
(function (root) {
  'use strict';

  function authHeaders(token) {
    return { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token };
  }

  // The pop-up brings its own small style sheet, so it works with any page style.
  const STYLE = `
    .grp-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,.45); display: flex; align-items: center; justify-content: center; z-index: 50; }
    .grp-box { background: #fff; color: #111; width: min(92vw, 380px); max-height: 85vh; overflow: auto; border-radius: 12px; padding: 16px; box-sizing: border-box; }
    .grp-box h3 { margin: 0 0 10px; }
    .grp-box input[type=text] { width: 100%; box-sizing: border-box; padding: 8px; font: inherit; }
    .grp-list { margin: 10px 0; max-height: 40vh; overflow: auto; border: 1px solid #ddd; border-radius: 8px; }
    .grp-list label { display: flex; gap: 8px; align-items: center; padding: 8px; border-bottom: 1px solid #eee; }
    .grp-error { color: #b00020; min-height: 1.2em; font-size: .9em; }
    .grp-actions { display: flex; gap: 8px; justify-content: flex-end; }
    .grp-actions button { padding: 8px 14px; font: inherit; border-radius: 8px; border: 1px solid #ccc; background: #f5f5f5; }
    .grp-actions button.primary { background: #1a73e8; border-color: #1a73e8; color: #fff; }`;

  function ensureStyle() {
    if (document.getElementById('grp-style')) return;
    const style = document.createElement('style');
    style.id = 'grp-style';
    style.textContent = STYLE;
    document.head.appendChild(style);
  }

  function el(tag, props, children) {
    const node = Object.assign(document.createElement(tag), props || {});
    for (const child of children || []) node.appendChild(child);
    return node;
  }

  const Groups = {
    async list(token) {
      if (!token) return [];
      const res = await fetch('/groups', { headers: authHeaders(token) });
      if (!res.ok) return [];
      return (await res.json()).groups || [];
    },

    async create(token, name, members) {
      const res = await fetch('/groups', { method: 'POST', headers: authHeaders(token), body: JSON.stringify({ name, members }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'could not create the group');
      return body;
    },

    /** Shows the "New group" pop-up: a name and a checkbox per user. */
    openCreateDialog({ token, me, users, onCreated }) {
      ensureStyle();
      const nameInput = el('input', { type: 'text', placeholder: 'Group name', maxLength: 40 });
      const error = el('div', { className: 'grp-error' });
      const boxes = users
        .filter((u) => u !== me)
        .map((u) => {
          const box = el('input', { type: 'checkbox', value: u });
          return { u, box, row: el('label', {}, [box, el('span', { textContent: u })]) };
        });
      const list = el('div', { className: 'grp-list' }, boxes.map((b) => b.row));
      if (boxes.length === 0) list.appendChild(el('p', { textContent: 'No other registered users yet.' }));

      const cancel = el('button', { type: 'button', textContent: 'Cancel' });
      const create = el('button', { type: 'button', textContent: 'Create', className: 'primary' });
      const box = el('div', { className: 'grp-box' }, [
        el('h3', { textContent: 'New group' }),
        nameInput,
        list,
        error,
        el('div', { className: 'grp-actions' }, [cancel, create]),
      ]);
      const backdrop = el('div', { className: 'grp-backdrop' }, [box]);
      const close = () => backdrop.remove();

      cancel.onclick = close;
      backdrop.onclick = (e) => {
        if (e.target === backdrop) close();
      };
      create.onclick = async () => {
        const members = boxes.filter((b) => b.box.checked).map((b) => b.u);
        if (!nameInput.value.trim()) return (error.textContent = 'Give the group a name.');
        if (members.length === 0) return (error.textContent = 'Pick at least one member.');
        create.disabled = true;
        try {
          const group = await Groups.create(token, nameInput.value.trim(), members);
          close();
          onCreated(group);
        } catch (err) {
          error.textContent = err.message;
          create.disabled = false;
        }
      };

      document.body.appendChild(backdrop);
      nameInput.focus();
    },
  };

  root.Groups = Groups;
})(typeof self !== 'undefined' ? self : this);
