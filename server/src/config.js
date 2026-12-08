/**
 * config.js
 * Owner: Student 1 (server core)
 *
 * Every tunable value of the server lives here and is read from environment
 * variables. This means nobody edits code to change the port or to switch
 * between Protocol A and Protocol B; you only change how you start the server:
 *
 *   npm run start:ws     -> Protocol A (ChatProto over WebSocket)
 *   npm run start:http   -> Protocol B (ChatProto over HTTP long-polling)
 *
 * The protocol can come from a command-line flag (--protocol=http, works the
 * same on Windows, macOS and Linux) or from the PROTOCOL environment variable.
 *
 * Rubric items served: "All clients successfully connect" (HOST = 0.0.0.0),
 * "Graceful close" (heartbeat timings), "Two application-layer protocols".
 */
const path = require('path');

const SUPPORTED_PROTOCOLS = ['ws', 'http'];

/** Reads a flag such as --protocol=http from the command line. */
function argFlag(name) {
  const prefix = `--${name}=`;
  const arg = process.argv.find((a) => a.startsWith(prefix));
  return arg ? arg.slice(prefix.length) : undefined;
}

function numberFromEnv(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Builds the configuration. `overrides` lets the automated tests start a
 * server on a random port with very short heartbeat timings.
 */
function loadConfig(overrides = {}) {
  const config = {
    // 0.0.0.0 = listen on every network interface (Wi-Fi, hotspot, Ethernet).
    // If we listened on 127.0.0.1 only the laptop itself could connect.
    host: process.env.HOST || '0.0.0.0',
    port: Number(argFlag('port')) || numberFromEnv('PORT', 3000),

    // 'ws' = Protocol A, 'http' = Protocol B.
    protocol: (argFlag('protocol') || process.env.PROTOCOL || 'ws').toLowerCase(),

    // Heartbeat: the server pings every client every 2 s and drops a client
    // that has been silent for more than 6 s. Worst case a dead phone is
    // removed after 6 + 2 = 8 s, inside the TA's 10 s limit.
    heartbeatIntervalMs: numberFromEnv('HEARTBEAT_INTERVAL_MS', 2000),
    heartbeatTimeoutMs: numberFromEnv('HEARTBEAT_TIMEOUT_MS', 6000),

    // Limits that protect the server from a broken or malicious client.
    maxFrameBytes: 64 * 1024, // largest WebSocket frame we accept
    maxBodyChars: 4000, // longest chat message text we accept

    // Path of the WebSocket endpoint and of the web client folder.
    wsPath: '/ws',
    clientDir: path.resolve(__dirname, '..', '..', 'client'),

    logLevel: (process.env.LOG_LEVEL || 'info').toLowerCase(),

    // Folder for the database / message journal (default: server/data).
    dataDir: process.env.DATA_DIR || path.resolve(__dirname, '..', 'data'),

    // true = accept any username with no password (core tests, quick demos
    // without accounts). false = Student 4's registration/login is enforced.
    openAuth: argFlag('open-auth') === 'true' || process.env.OPEN_AUTH === '1',
    ...overrides,
  };

  if (!SUPPORTED_PROTOCOLS.includes(config.protocol)) {
    throw new Error(
      `Unknown PROTOCOL "${config.protocol}". Use one of: ${SUPPORTED_PROTOCOLS.join(', ')}`
    );
  }
  if (config.heartbeatTimeoutMs <= config.heartbeatIntervalMs) {
    throw new Error('HEARTBEAT_TIMEOUT_MS must be larger than HEARTBEAT_INTERVAL_MS');
  }
  return config;
}

module.exports = { loadConfig, SUPPORTED_PROTOCOLS };
