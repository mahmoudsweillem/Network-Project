<!--
  Student 2's section of the 3-page design document. Hand this to Student 4 (PDF editor).
  Target length: about 1/2 page. Bullets only.
-->

## Protocol B: ChatProto over HTTP long-polling

- **Stack:** ChatProto (same JSON envelopes as Protocol A) / HTTP/1.1 / TCP / IP / Wi-Fi.
- **Requests:** `POST /http/open` → session id; `POST /http/send` carries one envelope; `GET /http/poll?ack=N` is held up to 4 s and answered with `{last, envelopes[]}` as soon as something arrives; `POST /http/close` leaves.
- **Push over request/response:** the phone always keeps one poll open; a DELIVER answers it immediately, then the phone opens the next poll.
- **Reliable poll channel:** queued envelopes are numbered; the server deletes them only after the next poll acknowledges `ack=last`, so a lost answer is sent again.
- **Liveness:** each request counts as a heartbeat; hold 4 s < timeout 6 s; a phone that stops polling leaves the active count within 8 s. An expired session gets `410 Gone` and the phone reconnects and SYNCs.

## Difference between Protocol A and Protocol B

- A keeps one full-duplex TCP connection and pushes frames; B uses a new HTTP request for every send and every poll.
- Overhead per message: a few bytes of WebSocket frame header (A) vs full HTTP headers per request (B).
- Push: real in A; simulated in B (held poll, then a new poll after every answer).
- Idle cost: ping frames (A) vs one request every 4 s per phone (B).
- Same envelopes and rules in both, so metric 1 isolates the transport.

## Reliability: no loss, no duplication, offline sync

- **Sequence numbers:** the server stores each message and gives it the next global `seq`; one message is accepted at a time, so two phones sending at once never share a `seq`.
- **Store, then ACK:** the message is written to disk (journal + fsync) before `ACK {id, seq}`; a server restart loses nothing that was ACKed.
- **Re-send with the same id:** un-ACKed messages are re-sent after reconnecting; the server answers a known id with the same ACK and delivers nothing new; the client also ignores DELIVER ids it already showed.
- **Catch-up:** after every reconnect the client sends `SYNC {lastSeq}` and receives every stored message after it, in order; a new device with `lastSeq = 0` receives the full history.
- **Automatic reconnect:** back-off 250 ms → 2 s, plus an immediate retry when the browser reports it is back online. No manual refresh.
