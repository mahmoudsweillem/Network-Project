/**
 * httpRouter.js
 * Owner: Student 1 (server core)
 *
 * A very small HTTP router on top of Node's built-in http module, so the
 * server needs only one dependency (ws). Other members register their own
 * routes on it without editing this file:
 *
 *   httpRouter.add('POST', '/send', handler)      // Student 2, Protocol B
 *   httpRouter.add('GET',  '/metrics', handler)   // Student 3, dashboard data
 *   httpRouter.add('POST', '/register', handler)  // Student 4, registration
 *
 * Requests that match no route are served from the client folder
 * (index.html, js, css), so a phone only types the laptop's address.
 */
const fs = require('fs');
const path = require('path');

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

/** Sends a JSON response. Exported so every module answers the same way. */
function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

/** Reads a request body as UTF-8 text, refusing bodies above `limit` bytes. */
function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function createHttpRouter({ staticDir, log }) {
  const routes = new Map(); // "GET /health" -> handler
  const extraFiles = new Map(); // "/dev" -> absolute file path

  function add(method, pathname, handler) {
    const key = `${method.toUpperCase()} ${pathname}`;
    if (routes.has(key)) throw new Error(`route already registered: ${key}`);
    routes.set(key, handler);
  }

  /** Serves one specific file at a fixed path (used for the /dev test page). */
  function addFile(pathname, filePath) {
    extraFiles.set(pathname, filePath);
  }

  function serveFile(res, filePath, method) {
    fs.stat(filePath, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      const type = CONTENT_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
      if (method === 'HEAD') return res.end();
      fs.createReadStream(filePath).pipe(res);
    });
  }

  function serveStatic(req, res, pathname) {
    if (extraFiles.has(pathname)) return serveFile(res, extraFiles.get(pathname), req.method);

    let decoded;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      res.writeHead(400);
      return res.end('Bad path');
    }
    const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
    const filePath = path.resolve(staticDir, relative);

    // Security: never serve anything outside the client folder (blocks ../../).
    if (filePath !== staticDir && !filePath.startsWith(staticDir + path.sep)) {
      res.writeHead(403);
      return res.end('Forbidden');
    }

    if (decoded === '/' && !fs.existsSync(filePath)) {
      // The web client (Student 3) is not in the repo yet: point to the test page.
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(
        '<!doctype html><meta name="viewport" content="width=device-width">' +
          '<p>Server is running. The chat client is not built yet.</p>' +
          '<p><a href="/dev">Open the developer test page</a></p>'
      );
    }
    serveFile(res, filePath, req.method);
  }

  /** The request handler given to http.createServer(). */
  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const handler = routes.get(`${req.method} ${url.pathname}`);
    try {
      if (handler) return await handler(req, res, url);
      if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, url.pathname);
      sendJson(res, 404, { error: 'not found' });
    } catch (err) {
      log.error(`HTTP ${req.method} ${url.pathname} failed:`, err.message);
      if (!res.headersSent) sendJson(res, err.status || 500, { error: err.message || 'server error' });
      else res.end();
    }
  }

  return { add, addFile, handle };
}

module.exports = { createHttpRouter, sendJson, readBody };
