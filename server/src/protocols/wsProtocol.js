/**
 * wsProtocol.js  -  Protocol A: ChatProto over WebSocket
 * Owner: Student 1
 *
 * Stack:  ChatProto (JSON envelopes)  /  WebSocket  /  TCP  /  IP  /  Wi-Fi
 *
 * How it works:
 *   1. The phone opens  ws://<laptop-ip>:<port>/ws . This starts as an HTTP
 *      request with "Upgrade: websocket"; the server answers
 *      "101 Switching Protocols" and from then on the same TCP connection
 *      carries WebSocket frames in both directions.
 *   2. Each text frame carries exactly one ChatProto envelope (JSON). The
 *      WebSocket layer keeps frame boundaries, so messages are never merged
 *      or split, and it decodes the payload as UTF-8 (Arabic works).
 *   3. The connection stays open: the server can push a DELIVER to the phone
 *      the moment a message arrives (true server push, full duplex).
 *   4. The server sends ping frames (heartbeat.js); the browser answers with
 *      pong frames automatically.
 *
 * We use the `ws` library for the WebSocket handshake and framing (the
 * project spec allows libraries). Each connection is handled by events on
 * Node's single event loop, so one silent or slow phone never blocks others.
 *
 * Rubric items served: "Implementation of at least two application-layer
 * protocols" (Protocol A), "Support for simultaneous multiple client
 * connections", "Graceful close".
 */
const { WebSocketServer, WebSocket } = require('ws');
const { ERROR_CODES } = require('./envelope');
const { EVENTS } = require('../core/events');

/**
 * Attaches the WebSocket endpoint to the existing HTTP server, so the page
 * and the chat use the same port (phones only need one address).
 */
function attachWebSocket({ server, connections, router, config, log, bus }) {
  const wss = new WebSocketServer({
    server,
    path: config.wsPath,
    maxPayload: config.maxFrameBytes, // bigger frames close that one connection (code 1009)
    perMessageDeflate: false, // compression adds latency and CPU; messages are small
  });

  wss.on('connection', (ws, req) => {
    const session = connections.create({
      transport: 'ws',
      remoteAddress: req.socket.remoteAddress,
      send: (text) => {
        if (ws.readyState !== WebSocket.OPEN) throw new Error('socket is not open');
        ws.send(text);
      },
      probe: () => {
        pingSentAt = Date.now();
        ws.ping();
      },
      terminate: () => ws.terminate(),
    });
    let pingSentAt = 0;

    // A pong (reply to our ping) proves the phone is still there, and the time
    // it took is the network round trip (shown live on the metrics dashboard).
    ws.on('pong', () => {
      connections.touch(session);
      if (pingSentAt) bus.emit(EVENTS.SESSION_RTT, { sessionId: session.id, rttMs: Date.now() - pingSentAt });
      pingSentAt = 0;
    });

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        router.reject(session, ERROR_CODES.BINARY_NOT_SUPPORTED, 'send JSON text frames only');
        return;
      }
      router.receive(session, data.toString('utf8'));
    });

    // Normal close (tab closed, app left) or abrupt close: just forget this
    // session. Nothing here can affect the other sessions.
    ws.on('close', (code) => connections.remove(session, `ws-close-${code}`));

    ws.on('error', (err) => {
      log.warn(`ws error from ${session.userId || session.remoteAddress}: ${err.message}`);
      connections.remove(session, 'ws-error');
      ws.terminate();
    });
  });

  wss.on('error', (err) => log.error('WebSocket server error:', err.message));

  log.info(`Protocol A ready: ChatProto over WebSocket at ${config.wsPath}`);

  return {
    close() {
      for (const client of wss.clients) client.terminate();
      wss.close();
    },
  };
}

module.exports = { attachWebSocket };
