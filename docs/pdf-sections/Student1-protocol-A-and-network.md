<!--
  Student 1's section of the 3-page design document. Hand this to Student 4 (PDF editor).
  Target length: about 1/3 page. Bullets only.
-->

## Network and link layer: how phones reach the server

- All devices join one Wi-Fi network / phone hotspot, so they share a private IPv4 subnet (e.g. 192.168.x.0/24 or 172.20.10.0/28). No routing or port forwarding is needed.
- The server listens on `0.0.0.0:3000` (every interface) and prints the laptop's LAN address at start-up; phones open `http://<laptop-ip>:3000` (or scan the QR code).
- The same port serves the web page and the WebSocket endpoint, and the client builds its socket URL from the page address, so no phone edits code or settings to join.
- We test before the demo that the hotspot does not isolate clients (some hotspots block device-to-device traffic).

## Protocol A: ChatProto over WebSocket

- **Stack:** ChatProto (JSON envelopes) / WebSocket / TCP / IP / Wi-Fi.
- **Setup:** an HTTP `GET /ws` with `Upgrade: websocket` → `101 Switching Protocols`; the TCP connection then stays open, full-duplex.
- **Message types:** `HELLO`, `WELCOME`, `MSG`, `ACK`, `DELIVER`, `SYNC`, `PING`/`PONG`, `ERROR` (full field list in `docs/protocol.md`).
- **Format:** one JSON object per WebSocket text frame: `{v, type, id, seq, from, to|group, ts, body}`. JSON escaping keeps quotes, backslashes, `\n`, `\t`, `|` and Arabic text intact; the frame length keeps message boundaries.
- **Rules:**
    - `HELLO` first, then `SYNC {lastSeq}` to replay missed messages.
    - The server stores a message before it sends `ACK {id, seq}`.
    - The client re-sends un-ACKed messages with the same `id`; repeated ids are ACKed but never delivered twice.
    - `from` is taken from the connection, never from the client.
    - Each message is delivered only to the recipient's sessions (and the sender's other devices).
- **Liveness:** the server sends a ping frame every 2 s and closes connections silent for more than 6 s, so a phone in airplane mode leaves the active count within 8 s.
- **Concurrency:** Node's event loop handles every socket asynchronously; envelopes from one connection are processed in order, and a silent or joining phone never blocks others.
- **Failure handling:** every handler has its own try/catch; a broken or closed socket only removes that one session.
