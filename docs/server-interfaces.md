# Server integration contracts (read this before coding your part)

Owner: Student 1. These are the exact file paths and function shapes `server/src/index.js` expects. If your file is at the right path and exports the right function, the server picks it up automatically: **nobody needs to edit `index.js`**. Until your file is merged, an in-memory fallback in `core/devFallbacks.js` is used.

**Run modes** (`server/package.json`):

| Command | Protocol | Login |
| --- | --- | --- |
| `npm run start:ws` | A (WebSocket) | required when Student 4's `features/auth.js` is merged |
| `npm run start:http` | B (HTTP long-polling) | same |
| `npm run start:open` | A | off: any username, no password (the `/dev` page, quick tests) |

Every module receives the shared context `ctx`:

| Field | What it is |
| --- | --- |
| `ctx.config` | Port, protocol (`'ws'` or `'http'`), heartbeat timings, limits (`config.js`) |
| `ctx.log` | Logger: `log.info()`, `log.warn()`, `log.error()`, `log.debug()` |
| `ctx.bus` | Event bus (`core/events.js`), see the `EVENTS` list there |
| `ctx.connections` | `ConnectionManager`: `create()`, `identify()`, `touch()`, `remove()`, `sessionsOf()`, `activeCount`, `onlineUsers()` |
| `ctx.httpRouter` | `add(method, path, handler(req, res, url))`; helpers `sendJson`, `readBody` in `http/httpRouter.js` |
| `ctx.router` | `receive(session, rawText)` handles one envelope; `sendTo(session, envelope)` |
| `ctx.delivery`, `ctx.auth` | The loaded delivery service and auth module |
| `ctx.server` | The Node `http.Server` |
| `ctx.onClose` | Array: push a clean-up function (close the database, end streams); called when the server stops |

## Student 2 — `server/src/delivery/deliveryService.js`

```js
module.exports.createDeliveryService = async (ctx) => ({
  // draft = { id, from, to?, group?, ts, body }
  async accept(draft) {
    // Store FIRST, then return. Same id seen before -> return the stored copy with duplicate: true.
    return { message: { ...draft, seq }, recipients: ['user1', ...], duplicate: false };
    // or, to refuse:  return { error: { code: 'UNKNOWN_RECIPIENT', message: '...' } };
  },
  // Every stored message for userId (as recipient OR sender) with seq > lastSeq, sorted by seq.
  async since(userId, lastSeq) { return [message, ...]; },
});
```

- `seq`: one global counter (1, 2, 3, …). The router puts it in the ACK and DELIVER.
- For a group message, `recipients` = all members of the group (ask Student 4's groups module).
- The router already: validates the envelope, sets `from` from the connection, sends the ACK, and delivers to `recipients` + the sender's other devices. Do not send anything yourself.

## Student 2 — `server/src/protocols/httpProtocol.js` (Protocol B)

```js
module.exports.attachHttpProtocol = (ctx) => {
  // Register routes, e.g. ctx.httpRouter.add('POST', '/send', handler)
  // For each client create ONE session:
  const session = ctx.connections.create({
    transport: 'http',
    remoteAddress,
    send: (text) => { /* push text into this session's outbox; answer a held poll if any */ },
    probe: () => {},          // HTTP cannot be pinged; each poll calls ctx.connections.touch(session)
    terminate: () => { /* end any held poll response */ },
  });
  // Every envelope text the client POSTs:  ctx.router.receive(session, bodyText)
  return { close() { /* end held polls */ } };
};
```

The heartbeat (`core/heartbeat.js`) removes an HTTP session that has not polled for 6 s, so keep the poll hold time **below 6 s** (for example 4 s), or call `ctx.connections.touch(session)` while a poll is held.

## Student 3 — `server/src/metrics/metrics.js`

```js
module.exports.attachMetrics = (ctx) => {
  const { EVENTS } = require('../core/events');
  ctx.bus.on(EVENTS.SESSION_OPEN, (e) => { /* ... */ });
  ctx.bus.on(EVENTS.SESSION_CLOSE, (e) => { /* ... */ });
  ctx.bus.on(EVENTS.MESSAGE_IN, (e) => { /* e.bytes */ });
  ctx.bus.on(EVENTS.CHAT_ACCEPTED, (e) => { /* messages per second */ });
  ctx.bus.on(EVENTS.CHAT_DELIVERED, (e) => { /* latency inputs */ });
  // Active connections at any moment: ctx.connections.activeCount
  ctx.httpRouter.add('GET', '/metrics', (req, res) => { /* ... */ });
};
```

Listeners must be fast and must never throw: they run inside message handling.

## Student 3 — the web client (`client/`)

- Served from `/` automatically. `index.html` must be at `client/index.html`.
- `GET /config` returns `{ protocol, wsPath, version, heartbeatIntervalMs }`: use it to pick the WebSocket or HTTP transport.
- WebSocket URL: `` `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws` ``. Never hard-code an IP.
- **Message ids:** `crypto.randomUUID()` does **not** exist on plain `http://192.168.x.x` pages (it needs HTTPS). Use `crypto.getRandomValues()` to make a 32-character hex id, as `server/src/http/devConsole.html` does.
- On open: `HELLO`, then `SYNC { lastSeq }`, then re-send every un-ACKed MSG with its **same id**.
- Ignore a `DELIVER` whose id you already showed. Show text with `textContent` and CSS `white-space: pre-wrap`.
- `server/src/http/devConsole.html` (`/dev`) is a minimal working example of all of this.

## Student 3 — reuse the client library (recommended)

`client/tools/chatproto-client.js` (Student 2) already implements both transports and every client-side reliability rule: HELLO → SYNC → re-send pending with the same id, duplicate filtering, `lastSeq`, automatic reconnect with back-off, reconnect on the browser `online` event, client keep-alive on WebSocket. It is tested by `server/test/httpProtocol.test.js` and `tests/rubric/runAll.js`.

```html
<script src="/tools/chatproto-client.js"></script>
<script>
  const chat = new ChatProtoClient({ user, token });     // protocol read from /config
  chat.on('message', (m) => addToChatLog(m.to === user ? m.from : m.to, m)); // m.group for groups
  chat.on('ack', (a) => markDelivered(a.id));
  chat.on('status', (s) => showStatus(s));               // connecting | online | offline | stopped
  chat.on('error', (e) => showError(e.code, e.message));
  await chat.start();
  const id = chat.send({ to: 'mona', body: text });      // or { group: 'team65', body: text }
</script>
```

Your own sent messages come back as `message` events only on your *other* devices (and in the replay after a reload), so add a message to the log yourself when you call `send()`.

## Student 4 — storage and groups (optional, picked up automatically)

The delivery service (Student 2) stores messages in `server/data/messages.jsonl` (append + fsync) until you provide a database store:

```js
// server/src/db/db.js
module.exports.createMessageStore = async (ctx) => ({
  async insert(message, recipients) {},   // must be on disk when it resolves (it is followed by the ACK)
  async findById(id) { return { message, recipients } || null; },
  async since(userId, lastSeq) { return [/* messages to OR from userId, seq > lastSeq, sorted by seq */]; },
  async maxSeq() { return 0; },
});
```

`message` = `{ id, seq, from, to?, group?, ts, body }`; `recipients` = array of usernames. The journal store already passes the restart check, so this is only needed if you move messages into your database.

```js
// server/src/features/groups.js
module.exports.createGroups = async (ctx) => {
  // register your routes here, e.g. ctx.httpRouter.add('POST', '/groups', ...)
  return { async membersOf(groupId) { return ['ali', 'mona', 'omar'] /* or null if no such group */; } };
};
```

The delivery service creates it once and also puts it in `ctx.groups`. It refuses group messages from non-members, and delivers to every member except the sender. Each member gets it exactly once through their own SYNC cursor.

**Login routes used by the test tools** (`tests/rubric/runAll.js`, `/tools/perf.html`, `/tools/chat-test.html`):

- `POST /register` with JSON `{ user, password }` → `201` (or `409` if the user exists)
- `POST /login` with JSON `{ user, password }` → `200 { token }`, or `401` for a wrong password
- If `/login` returns 404, the tools assume there is no registration yet.

Also expose `userExists(name)` on the object returned by `createAuth` so messages to unknown users are refused with `UNKNOWN_RECIPIENT`.

## Student 4 — `server/src/features/auth.js`

```js
module.exports.createAuth = (ctx) => {
  // Register your routes here, e.g. ctx.httpRouter.add('POST', '/register', ...), ('POST', '/login', ...)
  return {
    // hello = { type: 'HELLO', user, token? }
    // Return the username if the token is valid for that user, otherwise null (client gets ERROR AUTH_FAILED).
    async verifyHello(hello) { return validToken ? hello.user : null; },
  };
};
```

Group membership for fan-out lives with Student 4; Student 2's `accept()` asks it for the member list.
