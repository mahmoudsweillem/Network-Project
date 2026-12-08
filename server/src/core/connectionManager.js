/**
 * connectionManager.js
 * Owner: Student 1 (server core)
 *
 * Keeps track of every connected client ("session") and which user it belongs
 * to. It does not know anything about WebSockets or HTTP: each protocol
 * creates a session and gives it three functions:
 *
 *   send(text)   push one serialized envelope to this client
 *   probe()      ask the client to prove it is alive (WebSocket ping frame)
 *   terminate()  close the underlying connection immediately
 *
 * Because sessions are transport-independent, Protocol A (WebSocket) and
 * Protocol B (HTTP long-polling, Student 2) share the same routing code.
 *
 * A user can have several sessions at once (phone + laptop browser, the
 * "log in on a second device" check), so we keep userId -> Set<session>.
 *
 * Rubric items served: "All clients successfully connect" (active count),
 * "Support for simultaneous multiple client connections", "Server gracefully
 * handles closed sockets" (remove() is safe to call many times).
 */
const crypto = require('crypto');
const { EVENTS } = require('./events');

class ConnectionManager {
  /**
   * @param {{bus: import('events').EventEmitter, log: object}} deps
   */
  constructor({ bus, log }) {
    this.bus = bus;
    this.log = log;
    this.sessions = new Map(); // sessionId -> session
    this.byUser = new Map(); // userId -> Set<session>
  }

  /** Registers a new connection. Called by a protocol as soon as a client connects. */
  create({ transport, remoteAddress, send, probe = () => {}, terminate = () => {} }) {
    const now = Date.now();
    const session = {
      id: crypto.randomUUID(),
      userId: null, // set by identify() after HELLO
      transport, // 'ws' or 'http'
      remoteAddress: remoteAddress || 'unknown',
      connectedAt: now,
      lastSeen: now, // updated on every envelope and every pong
      closed: false,
      send,
      probe,
      terminate,
    };
    this.sessions.set(session.id, session);
    this.log.info(`connect    ${session.transport} ${session.remoteAddress} (active: ${this.activeCount})`);
    this.bus.emit(EVENTS.SESSION_OPEN, {
      sessionId: session.id,
      transport,
      remoteAddress: session.remoteAddress,
    });
    return session;
  }

  /** Links a session to a user after a successful HELLO. */
  identify(session, userId) {
    if (session.closed) return;
    if (session.userId && session.userId !== userId) this._unlinkUser(session);
    session.userId = userId;
    if (!this.byUser.has(userId)) this.byUser.set(userId, new Set());
    this.byUser.get(userId).add(session);
    this.log.info(`hello      ${userId} via ${session.transport} (${this.sessionsOf(userId).length} device(s))`);
    this.bus.emit(EVENTS.SESSION_IDENTIFIED, {
      sessionId: session.id,
      userId,
      transport: session.transport,
    });
  }

  /** Marks the session as alive right now (any envelope or pong received). */
  touch(session) {
    session.lastSeen = Date.now();
  }

  /**
   * Removes a session. Safe to call several times (heartbeat timeout, the
   * socket's 'close' event and a failed send can all call it for the same
   * client) - only the first call does anything.
   * @returns {boolean} true if the session was removed by this call
   */
  remove(session, reason = 'closed') {
    if (session.closed) return false;
    session.closed = true;
    this.sessions.delete(session.id);
    this._unlinkUser(session);
    this.log.info(`disconnect ${session.userId || '(anonymous)'} reason=${reason} (active: ${this.activeCount})`);
    this.bus.emit(EVENTS.SESSION_CLOSE, {
      sessionId: session.id,
      userId: session.userId,
      transport: session.transport,
      reason,
    });
    return true;
  }

  _unlinkUser(session) {
    if (!session.userId) return;
    const set = this.byUser.get(session.userId);
    if (!set) return;
    set.delete(session);
    if (set.size === 0) this.byUser.delete(session.userId);
  }

  /** All open sessions of one user (empty array if the user is offline). */
  sessionsOf(userId) {
    return Array.from(this.byUser.get(userId) || []);
  }

  isOnline(userId) {
    return this.byUser.has(userId);
  }

  /** Snapshot of every open session (safe to iterate while removing). */
  all() {
    return Array.from(this.sessions.values());
  }

  /** Number of open connections - the "active connections" metric. */
  get activeCount() {
    return this.sessions.size;
  }

  /** Names of users with at least one open session. */
  onlineUsers() {
    return Array.from(this.byUser.keys()).sort();
  }
}

module.exports = { ConnectionManager };
