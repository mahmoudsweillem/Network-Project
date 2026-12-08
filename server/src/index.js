/**
 * index.js  -  server entry point
 * Owner: Student 1 (server core, integration)
 *
 * Starts ONE HTTP server on one port. That port serves:
 *   - the web client (client/ folder) so phones only open http://<laptop-ip>:3000
 *   - Protocol A at /ws (WebSocket upgrade), when started with --protocol=ws
 *   - Protocol B routes (Student 2), when started with --protocol=http
 *   - /config  tells the client which protocol is active
 *   - /health  quick JSON status (active connections, online users)
 *   - /dev     a bare test page for Protocol A, for testing before the real client exists
 *
 * Run:
 *   npm run start:ws     Protocol A
 *   npm run start:http   Protocol B (needs Student 2's src/protocols/httpProtocol.js)
 *
 * The modules of other members are loaded if present (see devFallbacks.js),
 * so each member can merge their part without editing this file.
 */
const http = require('http');
const path = require('path');

const { loadConfig } = require('./config');
const { createLogger } = require('./core/logger');
const { createEventBus } = require('./core/events');
const { ConnectionManager } = require('./core/connectionManager');
const { createRouter } = require('./core/router');
const { startHeartbeat } = require('./core/heartbeat');
const { lanAddresses } = require('./core/network');
const { loadOptional, createMemoryDelivery, createOpenAuth } = require('./core/devFallbacks');
const { createHttpRouter, sendJson } = require('./http/httpRouter');
const { attachWebSocket } = require('./protocols/wsProtocol');
const { PROTOCOL_VERSION } = require('./protocols/envelope');

/**
 * Builds and starts the whole server.
 * @param {object} overrides  config values to override (used by the tests)
 * @returns {Promise<{ port:number, ctx:object, close:() => Promise<void> }>}
 */
async function startServer(overrides = {}) {
  const config = loadConfig(overrides);
  const log = createLogger(config.logLevel);
  const bus = createEventBus();
  const connections = new ConnectionManager({ bus, log });
  const httpRouter = createHttpRouter({ staticDir: config.clientDir, log });
  const server = http.createServer(httpRouter.handle);

  // Shared context handed to every module (members add routes/listeners with it).
  // onClose: modules push clean-up functions here (close the database, ...).
  const ctx = { config, log, bus, connections, httpRouter, server, onClose: [] };

  // ---- Modules owned by teammates (dev fallback until merged) --------------
  // openAuth (tests, --open-auth=true) skips Student 4's login and accepts any username.
  const authMod = config.openAuth
    ? { module: { createAuth: createOpenAuth } }
    : loadOptional('features/auth', () => ({ createAuth: createOpenAuth }), log);
  ctx.auth = await authMod.module.createAuth(ctx);

  const deliveryMod = loadOptional(
    'delivery/deliveryService',
    () => ({ createDeliveryService: createMemoryDelivery }),
    log
  );
  ctx.delivery = await deliveryMod.module.createDeliveryService(ctx);

  ctx.router = createRouter({
    connections,
    delivery: ctx.delivery,
    auth: ctx.auth,
    bus,
    config,
    log,
  });

  const metricsMod = loadOptional('metrics/metrics', () => ({ attachMetrics: () => {} }), log);
  metricsMod.module.attachMetrics(ctx);

  // Measuring tool upload route (Student 2): /tools/perf.html posts its CSV results here.
  const perfMod = loadOptional('perf/perfRoutes', () => ({ attachPerfRoutes: () => {} }), log);
  perfMod.module.attachPerfRoutes(ctx);

  // ---- The active application-layer protocol --------------------------------
  let protocolHandle;
  if (config.protocol === 'ws') {
    protocolHandle = attachWebSocket(ctx);
  } else {
    const httpMod = loadOptional('protocols/httpProtocol', () => null, log);
    if (!httpMod.module) {
      throw new Error('PROTOCOL=http needs src/protocols/httpProtocol.js (Student 2). Start with --protocol=ws for now.');
    }
    protocolHandle = httpMod.module.attachHttpProtocol(ctx);
  }

  // ---- Routes owned by Student 1 ---------------------------------------------------
  const startedAt = Date.now();
  httpRouter.add('GET', '/config', (req, res) =>
    sendJson(res, 200, {
      protocol: config.protocol,
      wsPath: config.wsPath,
      version: PROTOCOL_VERSION,
      heartbeatIntervalMs: config.heartbeatIntervalMs,
    })
  );
  httpRouter.add('GET', '/health', (req, res) =>
    sendJson(res, 200, {
      status: 'ok',
      protocol: config.protocol,
      activeConnections: connections.activeCount,
      onlineUsers: connections.onlineUsers(),
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
    })
  );
  httpRouter.addFile('/dev', path.join(__dirname, 'http', 'devConsole.html'));

  const stopHeartbeat = startHeartbeat({ connections, config, log });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, resolve);
  });
  const port = server.address().port;

  async function close() {
    stopHeartbeat();
    if (protocolHandle && protocolHandle.close) protocolHandle.close();
    for (const session of connections.all()) {
      connections.remove(session, 'server-shutdown');
      try {
        session.terminate();
      } catch {
        /* ignore */
      }
    }
    const closed = new Promise((resolve) => server.close(() => resolve()));
    if (server.closeAllConnections) server.closeAllConnections(); // also ends idle keep-alive sockets
    await closed;
    for (const fn of ctx.onClose.reverse()) {
      try {
        await fn();
      } catch (err) {
        log.warn('clean-up failed:', err.message);
      }
    }
  }

  return { port, ctx, close };
}

/** Prints the addresses phones should open. */
function printBanner(port, protocol, log) {
  const name = protocol === 'ws' ? 'A (ChatProto over WebSocket)' : 'B (ChatProto over HTTP long-polling)';
  log.info(`Server running, Protocol ${name}`);
  const addresses = lanAddresses();
  if (addresses.length === 0) {
    log.warn('No network interface found. Connect the laptop to the Wi-Fi/hotspot first.');
  }
  for (const { name: iface, address } of addresses) {
    log.info(`  phones open:  http://${address}:${port}   (${iface})`);
  }
  log.info(`  this laptop:  http://localhost:${port}    dashboard: /dashboard   health: /health   test page: /dev`);
}

if (require.main === module) {
  startServer()
    .then(({ port, ctx, close }) => {
      printBanner(port, ctx.config.protocol, ctx.log);

      const shutdown = () => {
        ctx.log.info('Shutting down...');
        close().then(() => process.exit(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);

      // Last line of defence during the demo: log unexpected errors instead of
      // crashing. Every handler already has its own try/catch.
      process.on('uncaughtException', (err) => ctx.log.error('uncaught exception:', err));
      process.on('unhandledRejection', (err) => ctx.log.error('unhandled rejection:', err));
    })
    .catch((err) => {
      console.error(`Could not start the server: ${err.message}`);
      if (err.code === 'EADDRINUSE') console.error('The port is busy. Close the other server or use --port=3001');
      process.exit(1);
    });
}

module.exports = { startServer };
