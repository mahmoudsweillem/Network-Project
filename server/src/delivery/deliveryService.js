/**
 * deliveryService.js
 * Owner: Student 2 (reliability)
 *
 * Decides, for every chat message, its sequence number, who must receive it,
 * and whether it is a re-send we have already stored. It is used by the
 * router (Student 1) for BOTH protocols, so Protocol A and Protocol B get exactly the
 * same reliability guarantees.
 *
 *   accept(draft)          called for every MSG
 *     1. same id already stored?  -> return it with duplicate: true
 *        (the router ACKs again but delivers nothing: NO DUPLICATION)
 *     2. work out the recipients (one user, or every member of a group)
 *     3. give it the next sequence number (1, 2, 3, ... for the whole server)
 *     4. STORE it (durable) and only then return
 *        (the router sends the ACK after this returns: NO LOSS)
 *
 *   since(userId, lastSeq) called for every SYNC
 *     every stored message to or from userId with seq > lastSeq, in order
 *     (a phone coming back from airplane mode gets exactly what it missed:
 *     INSTANT SYNCHRONIZATION; a new device with lastSeq 0 gets the history)
 *
 * accept() calls are processed one at a time, in arrival order, so two phones
 * sending at the same moment can never get the same seq, and seq order is
 * the order messages were stored.
 *
 * Rubric items served: "No message loss", "No message duplication",
 * "Instant synchronization of messages when clients reconnect".
 */
const path = require('path');
const { createJournalStore } = require('./messageStore');

/** require() a teammate's module if the file exists, otherwise null. */
function requireIfPresent(relativePath) {
  const full = path.resolve(__dirname, '..', relativePath);
  try {
    require.resolve(full);
  } catch {
    return null;
  }
  return require(full);
}

function refuse(code, message) {
  return { error: { code, message } };
}

/**
 * @param {object} ctx  shared server context (config, log, auth, ...)
 */
async function createDeliveryService(ctx) {
  const { log } = ctx;

  // Storage: Student 4's database if merged, otherwise the journal file.
  // config.messageStore = 'journal' forces the journal (used by the tests).
  const db = ctx.config.messageStore === 'journal' ? null : requireIfPresent('db/db');
  const store =
    db && typeof db.createMessageStore === 'function' ? await db.createMessageStore(ctx) : createJournalStore(ctx);
  log.info(`delivery: using ${db && db.createMessageStore ? "Student 4's database" : 'the journal'} message store`);
  if (ctx.onClose && store.close) ctx.onClose.push(() => store.close());

  // Group membership: Student 4's groups module if merged.
  const groups = requireIfPresent('features/groups');
  if (groups && typeof groups.createGroups === 'function') {
    ctx.groups = await groups.createGroups(ctx);
    log.info('delivery: group chat enabled');
  }

  let nextSeq = (await store.maxSeq()) + 1;

  async function recipientsOf(draft) {
    if (draft.to) {
      // With registration (Student 4), refuse users that do not exist.
      if (ctx.auth && typeof ctx.auth.userExists === 'function' && !(await ctx.auth.userExists(draft.to))) {
        return refuse('UNKNOWN_RECIPIENT', `no user called "${draft.to}"`);
      }
      return { recipients: [draft.to] };
    }

    if (!ctx.groups) return refuse('UNKNOWN_RECIPIENT', 'group chat is not available');
    const members = await ctx.groups.membersOf(draft.group);
    if (!members) return refuse('UNKNOWN_RECIPIENT', `no group called "${draft.group}"`);
    if (!members.includes(draft.from)) return refuse('UNKNOWN_RECIPIENT', 'you are not a member of this group');
    // One stored copy, delivered to every member except the sender. Each member
    // replays it once via its own SYNC cursor.
    return { recipients: members.filter((m) => m !== draft.from) };
  }

  async function acceptNow(draft) {
    const existing = await store.findById(draft.id);
    if (existing) {
      if (existing.message.from !== draft.from) {
        return refuse('BAD_FORMAT', 'this message id is already used by another sender');
      }
      return { message: existing.message, recipients: existing.recipients, duplicate: true };
    }

    const target = await recipientsOf(draft);
    if (target.error) return target;

    const message = {
      id: draft.id,
      seq: nextSeq,
      from: draft.from,
      ts: draft.ts,
      body: draft.body,
    };
    if (draft.group) message.group = draft.group;
    else message.to = draft.to;

    await store.insert(message, target.recipients); // durable before we return
    nextSeq += 1;
    return { message, recipients: target.recipients, duplicate: false };
  }

  // One accept() at a time (see header). A failed accept does not block the next.
  let queue = Promise.resolve();
  function accept(draft) {
    const run = queue.then(() => acceptNow(draft));
    queue = run.catch(() => {});
    return run;
  }

  async function since(userId, lastSeq) {
    return store.since(userId, lastSeq);
  }

  return { accept, since, store };
}

module.exports = { createDeliveryService };
