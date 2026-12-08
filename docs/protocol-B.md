# Protocol B — ChatProto over HTTP long-polling

Owner: Student 2. Uses the envelope, message types and rules of [protocol.md](protocol.md) sections 1–3 unchanged.

- **Layers:** ChatProto (JSON) / HTTP/1.1 / TCP / IP / Wi-Fi.
- **Problem it solves:** HTTP is request/response, so the server can never start a message to the phone. Long-polling simulates push: the phone always keeps one request open, and the server answers it as soon as it has something.

| Request | Body | Answer | Purpose |
| --- | --- | --- | --- |
| `POST /http/open` | none | `200 { sid, pollHoldMs, heartbeatTimeoutMs }` | Start a session (one "connection" in the active count). |
| `POST /http/send?sid=S` | one ChatProto envelope (HELLO, MSG, SYNC, PING) | `202 { ok:true }` after the server handled it, `410` if the session expired | Client → server. The client sends these one at a time, in order. |
| `GET /http/poll?sid=S&ack=N` | none | `200 { last, envelopes:[…] }`, `410` if expired | Server → client. Held open up to 4 s until there is something to deliver. |
| `POST /http/close?sid=S` | none | `204` | Leave cleanly (page closed). |

- **Outbox numbering:** every envelope the server queues for a session gets a number `n` = 1, 2, 3, …. A poll answer carries all queued envelopes and `last` = the highest `n` in it.
- **ack cursor:** the next poll sends `ack=last`. Only then does the server delete those envelopes. If an answer is lost on the way (signal dropped), the phone polls again with the old `ack` and gets the same envelopes again; the client ignores DELIVER ids it already showed.
- **Hold time:** a poll is answered immediately if something is queued, otherwise after 4 s with an empty list, and the phone polls again at once. 4 s stays below the 6 s heartbeat timeout, so a waiting phone is never mistaken for a dead one.
- **Liveness:** every request touches the session. A phone that stops polling (airplane mode) is silent for more than 6 s and is removed by the same heartbeat as Protocol A (worst case 8 s).
- **Expired session:** `410 Gone` → the client opens a new session, sends `HELLO`, `SYNC { lastSeq }`, re-sends un-ACKed MSGs with the same ids, and catches up from the message store.
- **Framing:** one envelope per POST body; poll answers hold an array with one element per envelope. Message boundaries never depend on a separator.

## How Protocol A and Protocol B differ

| | Protocol A — WebSocket | Protocol B — HTTP long-polling |
| --- | --- | --- |
| Connection | One TCP connection, opened once (HTTP Upgrade → 101) and kept | HTTP requests on keep-alive TCP connections; a new request for every send and every poll |
| Direction | Full duplex: either side sends at any time | Half duplex per request: the client asks, the server answers |
| Server push | Real: the server writes a frame the moment a message is stored | Simulated: the answer to a held poll; the phone must open a new poll after every answer |
| Per-message overhead | 2–14 byte frame header (+4-byte mask client → server) | Full HTTP request and response headers (hundreds of bytes) for each send and each poll |
| Message boundaries | WebSocket frame length | HTTP `Content-Length` of each body; poll answers are a JSON array |
| Liveness | Ping/pong frames every 2 s | Each poll request; hold 4 s < timeout 6 s |
| Lost data in transit | TCP retransmits; if the socket dies, SYNC replays from the store | Same, plus the `ack` cursor re-sends a lost poll answer |
| Cost when idle | Ping frames only | A request/response every 4 s per phone |

Both carry the same ChatProto envelopes with the same rules (protocol.md section 3), so measured differences come from the transport alone (metric 1).
