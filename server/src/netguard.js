import dns from 'node:dns';
import net from 'node:net';
import { isLoopbackHost } from './safety.js';
let active;
export function installNetguard() {
  if (active) return active;
  const attempts = [];
  const originalConnect = net.Socket.prototype.connect;
  const originalLookup = dns.lookup;
  net.Socket.prototype.connect = function (...args) {
    const options = args[0]; const host = typeof options === 'object' ? options.host : args[1];
    if (host && !isLoopbackHost(host)) { attempts.push({ kind: 'connect', host: 'non-loopback' }); throw Object.assign(new Error('Outbound network is disabled in this lab.'), { code: 'LAB_NETGUARD' }); }
    return originalConnect.apply(this, args);
  };
  dns.lookup = function (host, ...args) { if (!isLoopbackHost(host)) { attempts.push({ kind: 'dns' }); const callback = args.at(-1); return callback(Object.assign(new Error('Outbound DNS is disabled in this lab.'), { code: 'LAB_NETGUARD' })); } return originalLookup.call(this, host, ...args); };
  active = { attempts: () => [...attempts], selfTest: () => {
    try { const socket = new net.Socket(); socket.connect({ host: '192.0.2.1', port: 9 }); socket.destroy(); return { ok: false }; }
    catch (error) { attempts.pop(); return { ok: error.code === 'LAB_NETGUARD' }; }
  }, restore: () => { net.Socket.prototype.connect = originalConnect; dns.lookup = originalLookup; active = null; } };
  return active;
}
