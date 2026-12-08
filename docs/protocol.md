# ChatProto — application-layer protocol specification

Owner: Student 1 (envelope + Protocol A). Protocol B: [protocol-B.md](protocol-B.md) (Student 2).

ChatProto is our own application-layer protocol: the message types, the format, the meaning of each field, and the rules both sides follow. It is carried by two different transports:

- **Protocol A:** ChatProto over **WebSocket** (`/ws`), a persistent full-duplex connection.
- **Protocol B:** ChatProto over **HTTP long-polling** (Student 2), short request/response exchanges.

Both use exactly the same envelope, so the comparison isolates the transport behaviour.

## 1. Envelope format

Every message is **one JSON object** encoded as UTF-8 text.

```json
{ "v": 1, "type": "MSG", "id": "9f3c2a71b6e04d1f8c5a7e2b9d0c4f61", "to": "sara", "ts": 1765120000000, "body": "Hi Sara\nsecond line" }
```

| Field | Type | Sent by | Meaning |
| --- | --- | --- | --- |
| `v` | integer | both | Protocol version, always `1`. Other values are rejected (`BAD_VERSION`). |
| `type` | string | both | Envelope type, see section 2. |
| `id` | string, 8–64 chars `[A-Za-z0-9_-]` | client (MSG), server (ACK, DELIVER) | Unique message id created by the **sender**. Used for ACKs and duplicate detection. |
| `seq` | integer ≥ 1 | server | Sequence number given by the server when it stores a message. Increases by 1 for every stored message. |
| `user` | string, 1–32 chars | client (HELLO) | Username. Letters of any language, digits, `_ . -`. |
| `token` | string | client (HELLO) | Login token from registration (Student 4). Optional until auth is merged. |
| `from` | string | server | Sender username. **Set by the server from the connection, never taken from the client.** |
| `to` | string | both | Recipient username (one-to-one). |
| `group` | string | both | Group id (group chat). A MSG has exactly one of `to` or `group`. |
| `ts` | number (ms since 1970) | both | Time the sender pressed send (sender's clock). |
| `body` | string, 1–4000 chars | both | Message text. **Never trimmed or modified by the server.** |
| `lastSeq` | integer ≥ 0 | client (SYNC) | Highest `seq` the client has already received. |
| `code`, `message`, `refId` | string | server (ERROR) | Error code, human-readable reason, id of the envelope that caused it. |

## 2. Message types

| Type | Direction | Fields | Meaning |
| --- | --- | --- | --- |
| `HELLO` | client → server | `user`, `token?` | First envelope on every connection: "I am this user". |
| `WELCOME` | server → client | `user`, `sessionId`, `protocol`, `serverTime` | Identity accepted. |
| `MSG` | client → server | `id`, `to` or `group`, `ts`, `body` | A new chat message. |
| `ACK` | server → client | `id`, `seq` | Message `id` is **stored** with sequence number `seq`. |
| `DELIVER` | server → client | `id`, `seq`, `from`, `to` or `group`, `ts`, `body` | A chat message for this user (live, or replayed after SYNC). |
| `SYNC` | client → server | `lastSeq` | "Send me every stored message for me with `seq` > `lastSeq`." |
| `PING` / `PONG` | client ↔ server | `serverTime` (PONG) | Application keep-alive (used by Protocol B; Protocol A uses WebSocket ping frames). |
| `ERROR` | server → client | `code`, `message`, `refId?` | The envelope was refused. The connection stays open. |

Error codes: `BAD_JSON`, `BAD_FORMAT`, `BAD_VERSION`, `UNKNOWN_TYPE`, `NOT_IDENTIFIED`, `AUTH_FAILED`, `BINARY_NOT_SUPPORTED`, `TOO_LARGE`, `UNKNOWN_RECIPIENT`, `INTERNAL`.

## 3. Rules

1. **Identify first.** The first envelope on a connection must be `HELLO`. Anything else before it gets `ERROR NOT_IDENTIFIED`.
2. **Catch up after (re)connecting.** Right after `HELLO`, the client sends `SYNC { lastSeq }`. The server replays every missed message in `seq` order. This makes missed messages appear with no manual refresh.
3. **Store, then ACK.** The server stores a `MSG`, gives it a `seq`, then sends `ACK { id, seq }`. An ACK means "saved".
4. **Re-send with the same id.** If the client gets no ACK (for example the connection dropped), it re-sends the **same** envelope with the **same** `id` after reconnecting.
5. **No duplicates.** The server keeps the ids it has stored. A repeated `id` gets the same ACK again but is not delivered again. The client also ignores a `DELIVER` whose `id` it has already shown.
6. **Deliver only to the recipient.** A `DELIVER` goes to every open session of the recipient (`to`, or each `group` member) and to the sender's *other* devices. Never to anyone else.
7. **Order.** Envelopes from one connection are processed one at a time, in the order received. `seq` gives one global order for replay.
8. **Track the cursor.** The client keeps `lastSeq` = the highest `seq` it has received and sends it in the next `SYNC`.
9. **Bad input is answered, not fatal.** Invalid JSON, unknown types, missing fields or an over-long body get an `ERROR`. The connection and the server keep running.
10. **Text only.** Each envelope is one UTF-8 text unit (one WebSocket text frame in A, one HTTP body in B). Binary frames are refused.

## 4. Example exchange

```
Phone A                                   Server                                  Phone B
  | HELLO {user:"ali"}                      |                                        |
  |---------------------------------------->|                                        |
  |<------------------- WELCOME {user:"ali"}|                                        |
  | SYNC {lastSeq:0}                        |                                        |
  |---------------------------------------->|                                        |
  | MSG {id:"9f3c…", to:"mona", body:"Hi"}  |                                        |
  |---------------------------------------->| store as seq 17                        |
  |<------------------ ACK {id:"9f3c…",17}  |                                        |
  |                                         |-- DELIVER {id, seq:17, from:"ali"} --->|
```

If Mona is offline, nothing is sent at that moment. When she reconnects she sends `SYNC {lastSeq:16}` and receives `DELIVER seq 17`.

## 5. Protocol A — ChatProto over WebSocket

- **Layers:** ChatProto (JSON) / WebSocket / TCP / IP / Wi-Fi.
- **Connection setup:** the phone opens `ws://<laptop-ip>:3000/ws`. This starts as an HTTP `GET` with `Upgrade: websocket`; the server answers `101 Switching Protocols`. The same TCP connection then carries frames both ways until it closes.
- **Framing:** one ChatProto envelope = one WebSocket **text frame**. The frame header carries the length, so messages are never merged or split. Max frame size 64 KB (bigger frames close that connection with code 1009).
- **Server push:** the server writes a `DELIVER` frame the moment a message is stored. There is no polling and no request needed from the phone.
- **Liveness:** the server sends a WebSocket **ping frame** every 2 s. Browsers reply with a **pong frame** automatically. A connection silent for more than 6 s is closed (worst case 8 s).
- **Same port as the page:** the client builds the URL from `location.host`, so phones never type the IP inside the app.
- **Overhead per message:** 2–14 bytes of frame header (client→server frames are also masked with a 4-byte key), versus a full set of HTTP headers per request in Protocol B.

## 6. Protocol B and the comparison

Protocol B (ChatProto over HTTP long-polling) and the A-vs-B comparison are specified by Student 2 in [protocol-B.md](protocol-B.md).
