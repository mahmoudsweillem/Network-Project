# CSEN 503 — Real-Time Client-Server Messaging System

A real-time chat app for the CSEN 503 (Computer Networks) Winter 2026 project. One laptop runs the server; every team member's phone opens the chat as a mobile web page on the same Wi-Fi or phone hotspot. Messages use our own application-layer protocol, **ChatProto**, over one of two transports chosen at start-up:

- **Protocol A:** ChatProto over WebSocket (one persistent full-duplex connection)
- **Protocol B:** ChatProto over HTTP long-polling (request/response with held polls)

**Additional features:** (1) user registration with persistent storage (SQLite), (2) group chat.

## Team

| Member | Part | Main folders |
| --- | --- | --- |
| Student 1: Mahmoud Sweillem | Server core, Protocol A | `server/src/core/`, `server/src/protocols/` (envelope, ws), `server/src/http/` |
| Student 2: Ahmed Mostafa | Protocol B, reliability, testing tools | `server/src/delivery/`, `server/src/protocols/httpProtocol.js`, `client/tools/`, `tests/` |
| Student 3: Mohamed Omar | Web app, live metrics dashboard | `client/` (app), `server/src/metrics/` |
| Student 4: Mostafa Mohamed | Registration + storage, group chat, design document | `server/src/db/`, `server/src/features/`, `client/js/account.js`, `client/js/groups.js` |


## Requirements

- **Node.js 22.5 or newer** (the database uses Node's built-in SQLite). Check with `node --version`; install the LTS from nodejs.org if needed.
- A laptop and phones on the same Wi-Fi network or phone hotspot.

## Run

```bash
cd server
npm install
npm run start:ws      # Protocol A (WebSocket)
npm run start:http    # Protocol B (HTTP long-polling)
```

1. The server prints the address and a QR code, e.g. `http://192.168.1.20:3000`.
2. Open `http://localhost:3000/dashboard` on the laptop: live metrics and the same QR code.
3. Each phone scans the QR code (or types the address), creates an account and logs in.
4. To switch protocol: stop the server (Ctrl+C), start it with the other command, and reload the page on the phones. Accounts and messages are kept.

If the phones cannot open the page: allow Node.js through the laptop firewall on **private** networks, and check that the hotspot does not isolate devices.

| URL | What it is |
| --- | --- |
| `/` | The chat app |
| `/dashboard` | Live server metrics (connections, throughput, latency), QR code to join |
| `/metrics`, `/metrics/stream` | Metrics as JSON / as a live event stream |
| `/health`, `/config` | Server status; active protocol (used by the app) |
| `/tools/chat-test.html`, `/tools/perf.html` | Test chat; performance measuring tool |
| `/dev` | Minimal Protocol A test page (run with `npm run start:open`) |

Options: `--port=3001` (or `PORT`), `DATA_DIR` (database folder, default `server/data`), `LOG_LEVEL=debug`. Delete `server/data/` to start with no accounts and no messages.

## Test

```bash
cd server
npm test                        # 64 unit and integration tests, both protocols
cd ..
node tests/rubric/runAll.js     # the TA's steps against the running server, PASS/FAIL per item
```

## Repository layout

```
client/            mobile web app (index.html, css/, js/) and tools/ (client library, test pages)
server/src/        index.js, config.js
  core/            connections, router, heartbeat, events          (Student 1)
  protocols/       envelope (ChatProto), Protocol A, Protocol B     (Student 1, Student 2)
  http/            HTTP router, static files, /dev page             (Student 1)
  delivery/        sequence numbers, ACK, duplicates, replay        (Student 2)
  metrics/         live metrics, dashboard, QR code                 (Student 3)
  features/        registration/login, groups                       (Student 4)
  db/              SQLite schema and storage                        (Student 4)
server/test/       automated tests
tests/             rubric runner, performance summarizer
docs/              protocol specs, design document (PDF), performance results
```

## Documentation

- Design document (3 pages): [docs/design-document.pdf](docs/design-document.pdf)
- ChatProto and Protocol A: [docs/protocol.md](docs/protocol.md) · Protocol B and the comparison: [docs/protocol-B.md](docs/protocol-B.md)
- Server modules and how they connect: [docs/server-interfaces.md](docs/server-interfaces.md)
- Performance evaluation: [docs/performance/README.md](docs/performance/README.md)
- Evaluation-day checklist: [docs/demo-checklist.md](docs/demo-checklist.md)
