/**
 * helpers.js - test helpers for the server-core tests
 * Owner: Student 1
 *
 * A fake "phone": a WebSocket client that keeps every envelope it receives
 * and can wait for a specific one.
 */
const { WebSocket } = require('ws');
const crypto = require('crypto');

function newId() {
  return crypto.randomBytes(16).toString('hex');
}

/**
 * Connects a fake phone, sends HELLO (and SYNC) and waits for WELCOME.
 * @param {number} port
 * @param {string} user
 * @param {object} [options] { autoPong, lastSeq, skipHello }
 */
async function connectPhone(port, user, options = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { autoPong: options.autoPong !== false });
  const inbox = [];
  const waiters = [];

  ws.on('message', (data) => {
    const env = JSON.parse(data.toString('utf8'));
    inbox.push(env);
    for (const w of [...waiters]) {
      if (w.match(env)) {
        waiters.splice(waiters.indexOf(w), 1);
        w.resolve(env);
      }
    }
  });

  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });

  const phone = {
    ws,
    user,
    inbox,
    send(env) {
      ws.send(JSON.stringify({ v: 1, ...env }));
    },
    sendRaw(text) {
      ws.send(text);
    },
    /** Resolves with the first envelope (already received or future) that matches. */
    waitFor(match, timeoutMs = 2000) {
      const found = inbox.find(match);
      if (found) return Promise.resolve(found);
      return new Promise((resolve, reject) => {
        const waiter = { match, resolve };
        waiters.push(waiter);
        setTimeout(() => {
          const i = waiters.indexOf(waiter);
          if (i !== -1) {
            waiters.splice(i, 1);
            reject(new Error(`${user}: timed out waiting for an envelope`));
          }
        }, timeoutMs);
      });
    },
    /** Sends a chat message and waits for its ACK. */
    async chat(to, body) {
      const id = newId();
      phone.send({ type: 'MSG', id, to, ts: Date.now(), body });
      const ack = await phone.waitFor((e) => e.type === 'ACK' && e.id === id);
      return { id, seq: ack.seq };
    },
    delivered() {
      return inbox.filter((e) => e.type === 'DELIVER');
    },
    close() {
      ws.close();
    },
  };

  if (!options.skipHello) {
    phone.send({ type: 'HELLO', user });
    await phone.waitFor((e) => e.type === 'WELCOME');
    if (options.lastSeq !== undefined) phone.send({ type: 'SYNC', lastSeq: options.lastSeq });
  }
  return phone;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Polls `check()` until it returns true or the time runs out. */
async function eventually(check, timeoutMs = 2000, stepMs = 20) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await check()) return true;
    await sleep(stepMs);
  }
  return false;
}

module.exports = { connectPhone, newId, sleep, eventually };
