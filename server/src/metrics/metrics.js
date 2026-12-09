/**
 * metrics.js
 * Owner: Student 3 (server real-time metrics)
 *
 * Listens to the core's event bus (it never slows down message routing) and
 * keeps live statistics:
 *
 *   activeConnections   open ChatProto sessions right now (both protocols)
 *   onlineUsers         users with at least one open session
 *   messagesPerSec      chat messages accepted per second (average of the last 5 s)
 *   bytesInPerSec / bytesOutPerSec   ChatProto traffic (throughput)
 *   avgRttMs            average network round trip of the WebSocket ping/pong (Protocol A)
 *   avgServerDelayMs    time from receiving a message to pushing it to the recipient
 *   totals              messages, deliveries, connections opened/closed since start
 *   history             messages per second for the last 60 s (dashboard chart)
 *
 * Routes:
 *   GET /dashboard        the live dashboard page (open it on the laptop for the TA)
 *   GET /metrics          one JSON snapshot
 *   GET /metrics/stream   Server-Sent Events: a new snapshot every second and
 *                         immediately when a phone connects or leaves
 *                         (live updates, no reload)
 *   GET /join.svg         QR code of the address phones should open
 *
 * Rubric: "Server real-time metrics and statistics" (at least 2 metrics,
 * update live without a reload, each reacts correctly); also shows the
 * active-connection count used by "All clients connect" and "Graceful close".
 */
const path = require('path');
const { EVENTS } = require('../core/events');
const { lanAddresses } = require('../core/network');
const { sendJson } = require('../http/httpRouter');
const { toSvg, printQr } = require('./qr');

const HISTORY_SECONDS = 60;
const RATE_WINDOW_SECONDS = 5;

function attachMetrics(ctx) {
  const { bus, connections, httpRouter, config, server, log } = ctx;
  const startedAt = Date.now();

  const totals = { messages: 0, deliveries: 0, bytesIn: 0, bytesOut: 0, connectionsOpened: 0, connectionsClosed: 0 };

  // One bucket per second; the newest is last.
  const buckets = [];
  function bucket() {
    const second = Math.floor(Date.now() / 1000);
    let b = buckets[buckets.length - 1];
    if (!b || b.second !== second) {
      // fill skipped (idle) seconds with zeros so the chart has no holes
      const from = b ? b.second + 1 : second;
      for (let s = Math.max(from, second - HISTORY_SECONDS); s <= second; s++) {
        buckets.push({ second: s, messages: 0, bytesIn: 0, bytesOut: 0 });
      }
      while (buckets.length > HISTORY_SECONDS) buckets.shift();
      b = buckets[buckets.length - 1];
    }
    return b;
  }

  const rtts = new Map(); // sessionId -> last ping/pong round trip (ms)
  const accepted = new Map(); // message id -> time the server received it
  const serverDelays = []; // last 200 receive -> push delays (ms)

  bus.on(EVENTS.SESSION_OPEN, () => {
    totals.connectionsOpened += 1;
    pushNow();
  });
  bus.on(EVENTS.SESSION_IDENTIFIED, () => pushNow());
  bus.on(EVENTS.SESSION_CLOSE, ({ sessionId }) => {
    totals.connectionsClosed += 1;
    rtts.delete(sessionId);
    pushNow();
  });
  bus.on(EVENTS.MESSAGE_IN, ({ bytes }) => {
    totals.bytesIn += bytes;
    bucket().bytesIn += bytes;
  });
  bus.on(EVENTS.MESSAGE_OUT, ({ bytes }) => {
    totals.bytesOut += bytes;
    bucket().bytesOut += bytes;
  });
  bus.on(EVENTS.CHAT_ACCEPTED, ({ id, acceptedAt }) => {
    totals.messages += 1;
    bucket().messages += 1;
    accepted.set(id, acceptedAt);
    if (accepted.size > 5000) accepted.delete(accepted.keys().next().value);
  });
  bus.on(EVENTS.CHAT_DELIVERED, ({ id, deliveredAt }) => {
    totals.deliveries += 1;
    const at = accepted.get(id);
    if (at !== undefined) {
      serverDelays.push(deliveredAt - at);
      if (serverDelays.length > 200) serverDelays.shift();
    }
  });
  bus.on(EVENTS.SESSION_RTT, ({ sessionId, rttMs }) => rtts.set(sessionId, rttMs));

  const average = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
  const round = (x, d = 1) => (x === null ? null : Math.round(x * 10 ** d) / 10 ** d);

  function joinUrls() {
    const port = server.address() ? server.address().port : config.port;
    return lanAddresses().map((a) => `http://${a.address}:${port}`);
  }

  /** Everything the dashboard shows, as one JSON object. */
  function snapshot() {
    bucket(); // roll the clock forward even when idle
    const recent = buckets.slice(-RATE_WINDOW_SECONDS - 1, -1); // last 5 complete seconds
    const perSec = (key) => (recent.length ? recent.reduce((a, b) => a + b[key], 0) / recent.length : 0);
    const sessions = connections.all();
    return {
      time: Date.now(),
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      protocol: config.protocol,
      activeConnections: connections.activeCount,
      byTransport: {
        ws: sessions.filter((s) => s.transport === 'ws').length,
        http: sessions.filter((s) => s.transport === 'http').length,
      },
      onlineUsers: connections.onlineUsers(),
      messagesPerSec: round(perSec('messages'), 2),
      bytesInPerSec: Math.round(perSec('bytesIn')),
      bytesOutPerSec: Math.round(perSec('bytesOut')),
      avgRttMs: round(average([...rtts.values()])),
      avgServerDelayMs: round(average(serverDelays), 2),
      totals: { ...totals },
      // always 59 complete seconds, oldest first (zeros before the server started)
      history: [...Array(Math.max(0, HISTORY_SECONDS - buckets.length)).fill(0), ...buckets.slice(0, -1).map((b) => b.messages)],
      joinUrls: joinUrls(),
    };
  }

  // ---- Live stream (Server-Sent Events) --------------------------------------
  const streams = new Set();
  function send(res) {
    res.write(`data: ${JSON.stringify(snapshot())}\n\n`);
  }
  function pushNow() {
    for (const res of streams) send(res);
  }
  const ticker = setInterval(pushNow, 1000);
  ticker.unref();
  if (Array.isArray(ctx.onClose)) {
    ctx.onClose.push(() => {
      clearInterval(ticker);
      for (const res of streams) res.end();
      streams.clear();
    });
  }

  httpRouter.add('GET', '/metrics', (req, res) => sendJson(res, 200, snapshot()));

  httpRouter.add('GET', '/metrics/stream', (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
    });
    res.write('retry: 1000\n\n'); // the browser reconnects after 1 s if the stream breaks
    streams.add(res);
    send(res);
    req.on('close', () => streams.delete(res));
  });

  httpRouter.add('GET', '/join.svg', (req, res) => {
    const url = joinUrls()[0];
    const svg = url && toSvg(url);
    if (!svg) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
    res.end(svg);
  });

  httpRouter.addFile('/dashboard', path.join(__dirname, 'dashboard.html'));

  // Print the join QR code in the terminal once the server is listening.
  server.once('listening', () => {
    if (config.logLevel === 'silent') return;
    const url = joinUrls()[0];
    if (!url) return;
    log.info(`scan to join: ${url}`);
    printQr(url);
  });

  return { snapshot };
}

module.exports = { attachMetrics };
