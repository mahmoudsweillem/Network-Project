# tests/

Owner: Student 2 (testing lead). Needs Node.js 18+ and `npm install` done once in `server/`.

| Path | What it is | Run |
| --- | --- | --- |
| `rubric/runAll.js` | The TA's evaluation steps against a **running** server, with 4–5 virtual phones: connect, circle, isolation, special characters, merged/split, numbered 1..30 (no loss / no duplication), offline 1..5 then back online, duplicate re-send, simultaneous sends, silent + joining device, graceful close. Prints PASS/FAIL per item. | `node tests/rubric/runAll.js --url=http://localhost:3000` |
| `perf/summarize.js` | Turns the perf page's CSV files into the results table (`.md`) and chart (`.svg`) for the PDF. | see `docs/performance/README.md` |
| `lib/testPhone.js` | Virtual phone used by the scripts above: the real client library + login helper. | (library) |

Server unit and integration tests live in `server/test/` (`cd server && npm test`): Student 1's core tests, plus Student 2's `delivery.test.js` and `httpProtocol.test.js`.

**Run the rubric script after every merge, once per protocol:**

```bash
cd server && npm run start:ws          # terminal 1
node tests/rubric/runAll.js            # terminal 2 (from the repo root)
# stop the server, then
cd server && npm run start:http        # terminal 1
node tests/rubric/runAll.js            # terminal 2
```

A green run does not replace the real-phone run-through on the evaluation hotspot (airplane mode, auto-lock, client isolation).
