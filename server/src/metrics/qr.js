/**
 * qr.js
 * Owner: Student 3 (demo setup)
 *
 * Makes the QR code phones scan to join (rubric: "All team members' phones
 * join, e.g. by scanning a QR code; no one edits code on a phone").
 * Uses the QR encoder inside the small `qrcode-terminal` package:
 *   - toSvg(text)      an SVG for the dashboard page
 *   - printQr(text)    the same code drawn in the server's terminal
 * If the package is missing, both quietly do nothing (the URL is still shown).
 */
let QRCode = null;
let ErrorLevel = null;
let terminal = null;
try {
  QRCode = require('qrcode-terminal/vendor/QRCode');
  ErrorLevel = require('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel');
  terminal = require('qrcode-terminal');
} catch {
  /* optional */
}

function matrix(text) {
  if (!QRCode) return null;
  const qr = new QRCode(-1, ErrorLevel.M);
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const rows = [];
  for (let r = 0; r < n; r++) {
    const row = [];
    for (let c = 0; c < n; c++) row.push(qr.isDark(r, c));
    rows.push(row);
  }
  return rows;
}

/** SVG QR code (black squares on white, 4-module quiet zone), or null. */
function toSvg(text) {
  const m = matrix(text);
  if (!m) return null;
  const n = m.length;
  const size = n + 8;
  let path = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (m[r][c]) path += `M${c + 4} ${r + 4}h1v1h-1z`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

function printQr(text) {
  if (terminal) terminal.generate(text, { small: true });
}

module.exports = { toSvg, printQr };
