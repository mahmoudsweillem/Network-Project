/**
 * network.js
 * Owner: Student 1 (server core)
 *
 * Network/link layer helper: finds the laptop's IPv4 addresses on the local
 * network (Wi-Fi or hotspot) so the server can print the exact URL phones
 * must open. Phones and laptop are on the same subnet, so no routing or port
 * forwarding is needed: the phone reaches the laptop directly by its private
 * IP (e.g. 192.168.x.x or 172.20.10.x on an iPhone hotspot).
 */
const os = require('os');

/** Returns [{ name, address }] for every non-internal IPv4 interface. */
function lanAddresses() {
  const result = [];
  for (const [name, infos] of Object.entries(os.networkInterfaces())) {
    for (const info of infos || []) {
      // Node 18 reports family as 'IPv4'; some versions report the number 4.
      const isV4 = info.family === 'IPv4' || info.family === 4;
      if (isV4 && !info.internal) result.push({ name, address: info.address });
    }
  }
  return result;
}

module.exports = { lanAddresses };
