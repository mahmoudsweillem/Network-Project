/**
 * testPhone.js - virtual phones for the rubric runner and the perf tools
 * Owner: Student 2
 *
 * Wraps client/tools/chatproto-client.js (the same library the phones run)
 * and adds what a test needs: an inbox, waiting helpers, and login against
 * Student 4's registration routes when they exist.
 */
const path = require('path');
const ChatProtoClient = require(path.join(__dirname, '..', '..', 'client', 'tools', 'chatproto-client.js'));

function loadWebSocket() {
  if (globalThis.WebSocket) return globalThis.WebSocket; // Node 22+
  return require(path.join(__dirname, '..', '..', 'server', 'node_modules', 'ws')); // Node 18/20
}
const WebSocketImpl = loadWebSocket();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function eventually(check, timeoutMs = 3000, stepMs = 20) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (await check()) return true;
    await sleep(stepMs);
  }
  return false;
}

/**
 * Gets a login token if the server has registration (Student 4):
 *   POST /login    { user, password } -> 200 { token }
 *   POST /register { user, password } -> 201 (or 409 if the user exists)
 * Returns undefined when the server has no /login route (no auth yet).
 */
async function getToken(baseUrl, user, password) {
  const post = (p) =>
    fetch(baseUrl + p, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user, password }),
    });
  let res = await post('/login');
  if (res.status === 404) return undefined; // no registration on this server
  if (res.ok) return (await res.json()).token;
  await post('/register');
  res = await post('/login');
  if (!res.ok) throw new Error(`login failed for ${user}: HTTP ${res.status}`);
  return (await res.json()).token;
}

/**
 * Connects one virtual phone and waits until it is online.
 * @returns {Promise<ChatProtoClient & {inbox:object[]}>}
 */
async function connectPhone(baseUrl, user, { password = 'Test-1234', protocol = 'auto' } = {}) {
  const token = await getToken(baseUrl, user, password);
  const phone = new ChatProtoClient({ user, token, protocol, baseUrl, WebSocket: WebSocketImpl });
  phone.inbox = [];
  phone.errors = [];
  phone.on('message', (m) => phone.inbox.push(m));
  phone.on('error', (e) => phone.errors.push(e));
  let welcomed = false;
  phone.on('welcome', () => {
    welcomed = true;
  });
  await phone.start();
  if (!(await eventually(() => welcomed, 5000))) {
    phone.stop();
    throw new Error(`${user} could not connect (${phone.errors.map((e) => e.code).join(', ') || 'no WELCOME'})`);
  }
  return phone;
}

module.exports = { ChatProtoClient, connectPhone, getToken, eventually, sleep };
