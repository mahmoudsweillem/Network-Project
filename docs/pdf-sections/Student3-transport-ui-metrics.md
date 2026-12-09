<!--
  Student 3's section of the 3-page design document. Hand this to Student 4 (PDF editor).
  Target length: about 1/3 page. Bullets only.
-->

## Transport layer decisions

- **TCP for both protocols:** chat needs every message, in order; TCP gives reliable, ordered byte streams. Browsers cannot open raw UDP sockets.
- **One port for everything:** page, WebSocket upgrade, HTTP polls and metrics share port 3000, so one address (or QR code) is all a phone needs.
- **Many clients at once:** Node's event loop handles every socket without threads; no handler blocks, so a silent or joining phone never delays others.
- **Dead connections:** ping every 2 s, timeout 6 s, so a vanished phone leaves the active count within 8 s.

## Client application

- Mobile web app: no install; on a phone the chat list and the open chat are two screens.
- **Distinct chat logs:** one log per person (`u:<name>`) and per group (`g:<id>`). A message with a `group` field always goes to the group's log.
- Text is shown with `textContent` and `white-space: pre-wrap`, so it appears exactly as typed (and HTML is never executed).
- Status per message: pending (no ACK yet) → ✓ stored on the server; a connection indicator shows online / reconnecting.
- Reconnects and catches up by itself (back-off, browser `online` event, SYNC); never needs a manual refresh.

## Server metrics (live dashboard)

- **Metrics:** active connections, online users, throughput (messages/s and KB/s in and out), average network RTT (WebSocket ping/pong), average server delay (receive → push), totals, a 60-second chart.
- **Live:** pushed to the dashboard every second, and immediately on connect/disconnect, with Server-Sent Events (`/metrics/stream`).
- **Decoupled:** collected from the core's event bus, so measuring never slows down routing.
