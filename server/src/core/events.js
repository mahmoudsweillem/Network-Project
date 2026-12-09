/**
 * events.js
 * Owner: Student 1 (server core)
 *
 * The server's internal event bus. The core only *announces* what happens
 * (a phone connected, a message came in, a message was delivered). Other
 * parts listen without the core knowing about them. Student 3's metrics module
 * subscribes to these events to compute active connections, throughput and
 * latency, so metrics never slow down message routing.
 *
 * Payloads:
 *   SESSION_OPEN       { sessionId, transport, remoteAddress }
 *   SESSION_IDENTIFIED { sessionId, userId, transport }
 *   SESSION_CLOSE      { sessionId, userId, transport, reason }
 *   MESSAGE_IN         { sessionId, bytes, type }      every envelope received
 *   MESSAGE_OUT        { sessionId, bytes, type }      every envelope sent
 *   CHAT_ACCEPTED      { id, seq, from, to, group, clientTs, acceptedAt }
 *   CHAT_DELIVERED     { id, seq, toUser, sessionId, deliveredAt }
 *   SESSION_RTT        { sessionId, rttMs }   network round trip of a ping/pong (Protocol A)
 */
const { EventEmitter } = require('events');

const EVENTS = Object.freeze({
  SESSION_OPEN: 'session:open',
  SESSION_IDENTIFIED: 'session:identified',
  SESSION_CLOSE: 'session:close',
  MESSAGE_IN: 'message:in',
  MESSAGE_OUT: 'message:out',
  CHAT_ACCEPTED: 'chat:accepted',
  CHAT_DELIVERED: 'chat:delivered',
  SESSION_RTT: 'session:rtt',
});

function createEventBus() {
  const bus = new EventEmitter();
  bus.setMaxListeners(50);
  return bus;
}

module.exports = { EVENTS, createEventBus };
