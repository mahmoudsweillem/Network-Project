# client/tools/

Owner: Student 2. Served by the server at `/tools/...` on both protocols.

| File | URL | Purpose |
| --- | --- | --- |
| `chatproto-client.js` | `/tools/chatproto-client.js` | The ChatProto client library: Protocol A and B, re-send, duplicate filter, SYNC, auto-reconnect. Student 3's app can use it directly (see `docs/server-interfaces.md`). |
| `chat-test.html` | `/tools/chat-test.html` | Bare test chat for real phones: send, Send 1..10, TA special-character text. |
| `perf.html` | `/tools/perf.html` | Performance tool for all three metrics (Echo / Sender roles, RTT, CSV upload). |
