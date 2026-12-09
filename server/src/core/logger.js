/**
 * logger.js
 * Owner: Student 1 (server core)
 *
 * A tiny levelled logger with timestamps. Using one logger everywhere keeps
 * the server console readable during the demo, and LOG_LEVEL=debug shows every
 * envelope when we need to debug.
 */
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

function createLogger(level = 'info') {
  const threshold = LEVELS[level] ?? LEVELS.info;

  function write(name, args) {
    if (LEVELS[name] < threshold) return;
    const time = new Date().toISOString().slice(11, 23); // HH:MM:SS.mmm
    const line = `[${time}] ${name.toUpperCase().padEnd(5)}`;
    (name === 'error' ? console.error : console.log)(line, ...args);
  }

  return {
    debug: (...args) => write('debug', args),
    info: (...args) => write('info', args),
    warn: (...args) => write('warn', args),
    error: (...args) => write('error', args),
  };
}

module.exports = { createLogger };
