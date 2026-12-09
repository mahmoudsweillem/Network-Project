/**
 * groups.js
 * Owner: Student 4 (group chat)
 *
 * Routes (Authorization: Bearer <token>):
 *   POST /groups  { name, members: [usernames] } -> 201 { id, name, members }
 *                 the creator is added automatically; every member must exist
 *   GET  /groups  -> { groups: [{ id, name, members }] }  groups I am a member of
 *
 * Group messages use the normal ChatProto MSG with `group: <id>` instead of
 * `to`. Student 2's delivery service calls membersOf(id) for every group message:
 *   - only members may send to the group;
 *   - the message is stored ONCE, with one recipient row per member except
 *     the sender (db/schema.sql, message_recipients);
 *   - each member's phone gets it live, or later through its own SYNC
 *     cursor, so an offline member receives every missed group message
 *     exactly once.
 * The client files every message with a `group` field under that group's
 * chat log, so group messages never appear in one-to-one chats.
 *
 * Rubric: "Group chat" checks 1 (3+ members all receive), 2 (offline member
 * gets all missed group messages exactly once), 3 (never in one-to-one chats).
 */
const crypto = require('crypto');
const { openDatabase, transaction } = require('../db/db');
const { sendJson } = require('../http/httpRouter');
const { userFromRequest, readJson } = require('./auth');

const MAX_MEMBERS = 50;

function createGroups(ctx) {
  const db = openDatabase(ctx);

  const userExists = db.prepare('SELECT 1 FROM users WHERE name = ?');
  const insertGroup = db.prepare('INSERT INTO chat_groups (id, name, created_by, created_at) VALUES (?, ?, ?, ?)');
  const insertMember = db.prepare('INSERT OR IGNORE INTO group_members (group_id, user) VALUES (?, ?)');
  const getGroup = db.prepare('SELECT id, name FROM chat_groups WHERE id = ?');
  const membersQuery = db.prepare('SELECT user FROM group_members WHERE group_id = ? ORDER BY user');
  const groupsOfUser = db.prepare(`
    SELECT g.id, g.name FROM chat_groups g
      JOIN group_members m ON m.group_id = g.id
     WHERE m.user = ? ORDER BY g.created_at`);

  function membersOfSync(id) {
    if (!getGroup.get(id)) return null;
    return membersQuery.all(id).map((r) => r.user);
  }

  if (ctx.httpRouter) {
    ctx.httpRouter.add('POST', '/groups', async (req, res) => {
      const me = userFromRequest(db, req);
      if (!me) return sendJson(res, 401, { error: 'log in first' });

      const { name, members } = await readJson(req);
      const groupName = typeof name === 'string' ? name.trim() : '';
      if (!groupName || groupName.length > 40) return sendJson(res, 400, { error: 'group name: 1 to 40 characters' });
      if (!Array.isArray(members)) return sendJson(res, 400, { error: 'members must be a list of usernames' });

      const all = [...new Set([me, ...members.filter((m) => typeof m === 'string')])];
      if (all.length < 2) return sendJson(res, 400, { error: 'add at least one other member' });
      if (all.length > MAX_MEMBERS) return sendJson(res, 400, { error: `at most ${MAX_MEMBERS} members` });
      const unknown = all.filter((u) => !userExists.get(u));
      if (unknown.length) return sendJson(res, 400, { error: `unknown user(s): ${unknown.join(', ')}` });

      // Group ids follow the ChatProto name rule, so they fit in MSG.group.
      const id = 'g-' + crypto.randomBytes(5).toString('hex');
      transaction(db, () => {
        insertGroup.run(id, groupName, me, Date.now());
        for (const u of all) insertMember.run(id, u);
      });
      ctx.log.info(`group      ${id} "${groupName}" by ${me}: ${all.join(', ')}`);
      sendJson(res, 201, { id, name: groupName, members: all.sort() });
    });

    ctx.httpRouter.add('GET', '/groups', (req, res) => {
      const me = userFromRequest(db, req);
      if (!me) return sendJson(res, 401, { error: 'log in first' });
      const groups = groupsOfUser.all(me).map((g) => ({ id: g.id, name: g.name, members: membersOfSync(g.id) }));
      sendJson(res, 200, { groups });
    });
  }

  return {
    /** Members of a group (array of usernames), or null if it does not exist. */
    async membersOf(id) {
      return membersOfSync(id);
    },
  };
}

module.exports = { createGroups };
