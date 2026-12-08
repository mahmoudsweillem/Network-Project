/**
 * chatproto-client.js
 * Owner: Student 2 (Protocol B + reliability). Student 3's chat app may use it as-is.
 *
 * One ChatProto client that works over BOTH transports:
 *   - Protocol A: WebSocket   (ws://host/ws)
 *   - Protocol B: HTTP long-polling (/http/open, /http/send, /http/poll)
 * It runs in the phone's browser (<script src="/tools/chatproto-client.js">)
 * and in Node.js 18+ (require), so the automated tests exercise the SAME code
 * the phones run.
 *
 * Client-side reliability rules (see docs/protocol.md, section 3):
 *   - every MSG gets a random id; it stays in `pending` until its ACK arrives;
 *   - after every (re)connect: HELLO, SYNC { lastSeq }, then re-send every
 *     pending MSG with the SAME id (the server drops duplicates);
 *   - DELIVER ids already shown are ignored (no duplicates on screen);
 *   - lastSeq = highest seq received, so SYNC asks only for what was missed;
 *   - reconnect automatically with back-off (250 ms .. 2 s), and immediately
 *     when the browser reports it is back online. No manual refresh, ever.
 *
 * Usage:
 *   const chat = new ChatProtoClient({ user: 'ali', token });  // protocol: 'auto' reads /config
 *   chat.on('message', (env) => show(env));   // DELIVER: { id, seq, from, to|group, ts, body }
 *   chat.on('ack', (env) => markSent(env.id));
 *   chat.on('status', (s) => showStatus(s)); // 'connecting' | 'online' | 'offline' | 'stopped'
 *   chat.on('error', (env) => console.warn(env.code, env.message));
 *   await chat.start();
 *   chat.send({ to: 'mona', body: 'hi' });   // or { group: 'team65', body }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChatProtoClient = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PROTOCOL_VERSION = 1;
  const RETRY_MIN_MS = 250;
  const RETRY_MAX_MS = 2000;
  const WS_PING_EVERY_MS = 4000; // client keep-alive on Protocol A
  const WS_SILENCE_LIMIT_MS = 10000; // no envelope for this long -> reconnect

  function cryptoImpl() {
    if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.getRandomValues) {
      return globalThis.crypto;
    }
    // Node 18 without the global
    return require('crypto').webcrypto;
  }

  /** 32 hex characters. crypto.randomUUID() is NOT used: it needs HTTPS on phones. */
  function newId() {
    const bytes = cryptoImpl().getRandomValues(new Uint8Array(16));
    let out = '';
    for (const b of bytes) out += b.toString(16).padStart(2, '0');
    return out;
  }

  function wire(env) {
    return JSON.stringify(Object.assign({ v: PROTOCOL_VERSION }, env));
  }

  class ChatProtoClient {
    /**
     * @param {object} opts
     * @param {string} opts.user
     * @param {string} [opts.token]       login token (registration, Student 4)
     * @param {'auto'|'ws'|'http'} [opts.protocol='auto']
     * @param {string} [opts.baseUrl]     default: the page's origin
     * @param {Function} [opts.WebSocket] WebSocket class (Node 18/20: require('ws'))
     * @param {Function} [opts.fetch]
     */
    constructor(opts) {
      this.user = opts.user;
      this.token = opts.token;
      this.protocol = opts.protocol || 'auto';
      const origin = typeof location !== 'undefined' ? location.origin : '';
      this.baseUrl = String(opts.baseUrl || origin).replace(/\/+$/, '');
      this.WebSocketImpl = opts.WebSocket || globalThis.WebSocket;
      this.fetchImpl = opts.fetch || globalThis.fetch.bind(globalThis);

      this.status = 'idle';
      this.lastSeq = 0;
      this.seen = new Set(); // DELIVER ids already handed to the app
      this.pending = new Map(); // id -> MSG envelope waiting for its ACK
      this.listeners = {};
      this.conn = null;
      this.generation = 0; // increases on every new connection; old callbacks are ignored
      this.retryMs = RETRY_MIN_MS;
      this.retryTimer = null;
      this.stopped = true;

      this._onOnline = () => this.reconnectNow();
      this._onVisible = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'visible' && this.status !== 'online') {
          this.reconnectNow();
        }
      };
    }

    on(event, fn) {
      (this.listeners[event] = this.listeners[event] || []).push(fn);
      return this;
    }

    _emit(event, data) {
      for (const fn of this.listeners[event] || []) {
        try {
          fn(data);
        } catch (err) {
          if (typeof console !== 'undefined') console.error(err);
        }
      }
    }

    _setStatus(s) {
      if (this.status === s) return;
      this.status = s;
      this._emit('status', s);
    }

    /** Reads /config (when protocol is 'auto') and connects. */
    async start() {
      if (this.protocol === 'auto') {
        const res = await this.fetchImpl(this.baseUrl + '/config', { cache: 'no-store' });
        this.protocol = (await res.json()).protocol;
      }
      this.stopped = false;
      if (typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('online', this._onOnline);
        document.addEventListener('visibilitychange', this._onVisible);
      }
      this._connect();
    }

    /** Disconnects and stops reconnecting. Pending messages are kept for start(). */
    stop() {
      this.stopped = true;
      clearTimeout(this.retryTimer);
      this.generation += 1;
      if (this.conn) this.conn.close();
      this.conn = null;
      if (typeof window !== 'undefined' && window.removeEventListener) {
        window.removeEventListener('online', this._onOnline);
        document.removeEventListener('visibilitychange', this._onVisible);
      }
      this._setStatus('stopped');
    }

    /** Drops the current connection (it may be dead) and connects again now. */
    reconnectNow() {
      if (this.stopped) return;
      clearTimeout(this.retryTimer);
      this.generation += 1;
      if (this.conn) this.conn.close();
      this.conn = null;
      this.retryMs = RETRY_MIN_MS;
      this._connect();
    }

    /**
     * Sends a chat message. Returns its id. If offline it is sent after reconnecting.
     * @param {{to?:string, group?:string, body:string}} msg
     */
    send(msg) {
      const env = { type: 'MSG', id: msg.id || newId(), ts: Date.now(), body: msg.body };
      if (msg.group) env.group = msg.group;
      else env.to = msg.to;
      this.pending.set(env.id, env);
      this.seen.add(env.id); // our own message, if replayed later, is not shown twice
      if (this.status === 'online' && this.conn) this.conn.send(env);
      return env.id;
    }

    /** Sends an envelope exactly as given (used by tests, e.g. a duplicate re-send). */
    sendEnvelope(env) {
      if (this.conn) this.conn.send(env);
    }

    // ---- Connection life cycle (shared by both transports) -------------------

    _connect() {
      if (this.stopped) return;
      const gen = ++this.generation;
      this._setStatus('connecting');
      this.conn = this.protocol === 'http' ? this._openHttp(gen) : this._openWs(gen);
    }

    _opened(gen) {
      if (gen !== this.generation) return;
      this.retryMs = RETRY_MIN_MS;
      this._setStatus('online');
      const hello = { type: 'HELLO', user: this.user };
      if (this.token) hello.token = this.token;
      this.conn.send(hello);
      this.conn.send({ type: 'SYNC', lastSeq: this.lastSeq });
      for (const env of this.pending.values()) this.conn.send(env); // same ids
    }

    _received(gen, env) {
      if (gen !== this.generation || !env || typeof env !== 'object') return;
      switch (env.type) {
        case 'WELCOME':
          this._emit('welcome', env);
          break;
        case 'ACK':
          this.pending.delete(env.id);
          this._emit('ack', env);
          break;
        case 'DELIVER':
          if (env.seq > this.lastSeq) this.lastSeq = env.seq;
          if (this.seen.has(env.id)) return;
          this.seen.add(env.id);
          this._emit('message', env);
          break;
        case 'ERROR':
          if (env.refId) this.pending.delete(env.refId); // refused: re-sending will not help
          this._emit('error', env);
          if (env.code === 'AUTH_FAILED') this.stop();
          break;
        default:
          break; // PONG and future types
      }
    }

    _closed(gen) {
      if (gen !== this.generation) return;
      this.conn = null;
      if (this.stopped) return;
      this._setStatus('offline');
      clearTimeout(this.retryTimer);
      this.retryTimer = setTimeout(() => this._connect(), this.retryMs);
      this.retryMs = Math.min(this.retryMs * 2, RETRY_MAX_MS);
    }

    // ---- Protocol A: WebSocket -------------------------------------------------

    _openWs(gen) {
      const url = this.baseUrl.replace(/^http/, 'ws') + '/ws';
      const ws = new this.WebSocketImpl(url);
      let lastHeard = Date.now();
      let keepAlive = null;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearInterval(keepAlive);
        this._closed(gen);
      };

      ws.onopen = () => {
        lastHeard = Date.now();
        // A socket can look open while the network is gone: ping and give up
        // if nothing at all comes back for 10 s.
        keepAlive = setInterval(() => {
          if (Date.now() - lastHeard > WS_SILENCE_LIMIT_MS) {
            try {
              ws.close();
            } catch (e) {
              /* ignore */
            }
            finish();
          } else if (ws.readyState === 1) ws.send(wire({ type: 'PING' }));
        }, WS_PING_EVERY_MS);
        this._opened(gen);
      };
      ws.onmessage = (event) => {
        lastHeard = Date.now();
        let env;
        try {
          env = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data));
        } catch (e) {
          return;
        }
        this._received(gen, env);
      };
      ws.onclose = finish;
      ws.onerror = () => {}; // 'close' always follows

      return {
        send: (env) => {
          if (ws.readyState === 1) ws.send(wire(env));
        },
        close: () => {
          done = true;
          clearInterval(keepAlive);
          try {
            ws.close();
          } catch (e) {
            /* ignore */
          }
        },
      };
    }

    // ---- Protocol B: HTTP long-polling -----------------------------------------

    _openHttp(gen) {
      const self = this;
      let sid = null;
      let ack = 0; // highest outbox number received: sent back on the next poll
      let pollHoldMs = 4000;
      let closed = false;
      let sending = false;
      const outQueue = []; // envelopes to POST, strictly one after another (keeps order)
      const inFlight = new Set(); // AbortControllers of running requests

      function request(path, options, timeoutMs) {
        const controller = new AbortController();
        inFlight.add(controller);
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        return self
          .fetchImpl(self.baseUrl + path, Object.assign({ cache: 'no-store', signal: controller.signal }, options))
          .finally(() => {
            clearTimeout(timer);
            inFlight.delete(controller);
          });
      }

      function fail() {
        if (closed) return;
        closed = true;
        for (const c of inFlight) c.abort();
        self._closed(gen);
      }

      async function pump() {
        if (sending || !sid || closed) return;
        sending = true;
        try {
          while (outQueue.length && !closed) {
            const res = await request(
              `/http/send?sid=${encodeURIComponent(sid)}`,
              { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: wire(outQueue[0]) },
              8000
            );
            if (res.status === 410 || res.status >= 500) return fail();
            outQueue.shift(); // 202, or a 4xx that re-sending would not fix
          }
        } catch (e) {
          fail(); // network error: MSGs are still in `pending` and are re-sent after reconnecting
        } finally {
          sending = false;
        }
      }

      async function pollLoop() {
        while (!closed) {
          let data;
          try {
            const res = await request(`/http/poll?sid=${encodeURIComponent(sid)}&ack=${ack}`, { method: 'GET' }, pollHoldMs + 4000);
            if (!res.ok) return fail(); // 410 = session expired -> new session
            data = await res.json();
          } catch (e) {
            return fail();
          }
          if (closed) return;
          for (const env of data.envelopes) self._received(gen, env);
          ack = data.last;
        }
      }

      (async () => {
        try {
          const res = await request('/http/open', { method: 'POST' }, 5000);
          if (!res.ok) return fail();
          const info = await res.json();
          sid = info.sid;
          pollHoldMs = info.pollHoldMs || pollHoldMs;
        } catch (e) {
          return fail();
        }
        if (closed) return;
        self._opened(gen); // queues HELLO, SYNC and pending MSGs
        pollLoop();
      })();

      return {
        send(env) {
          outQueue.push(env);
          pump();
        },
        close() {
          if (closed) return;
          closed = true;
          for (const c of inFlight) c.abort();
          if (sid) {
            const url = `${self.baseUrl}/http/close?sid=${encodeURIComponent(sid)}`;
            if (typeof navigator !== 'undefined' && navigator.sendBeacon) navigator.sendBeacon(url);
            else self.fetchImpl(url, { method: 'POST' }).catch(() => {});
          }
        },
      };
    }
  }

  ChatProtoClient.newId = newId;
  return ChatProtoClient;
});
