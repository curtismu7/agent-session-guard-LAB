export const LAB_NAME = 'agent-session-guard-lab';
const PROXY_DOMAIN = 'local.ping-devops.com';
// The shared lab-proxy sends Host <container-name>.local.ping-devops.com:<container port> on
// every hop (map $cookie_lab $lab_host), so the :7845 pair is allowed beside the browser-facing
// :8443 forms. Loopback names keep their port check via hostGuard's loopback rule.
export function defaultAllowedHosts(port) { return [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`, `${LAB_NAME}.${PROXY_DOMAIN}:8443`, `${LAB_NAME}.${PROXY_DOMAIN}:${port}`]; }
export function hostGuard(allowed, port = process.env.PORT || 7845) { return (req, res, next) => {
  const host = String(req.headers.host).toLowerCase();
  const name = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0];
  const loopback = (name === 'localhost' || name === '127.0.0.1' || name === '[::1]') && host.endsWith(`:${req.socket.localPort || port}`);
  if (!allowed.has(host) && !loopback) return res.status(421).json({ error: 'bad_host', message: 'This Host is not allowed.' }); next();
}; }
export function writeGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin) { try { if (new URL(origin).host !== req.headers.host) return res.status(403).json({ error: 'cross_origin', message: 'Writes must come from the same origin.' }); } catch { return res.status(403).json({ error: 'cross_origin', message: 'Writes must come from the same origin.' }); } }
  if (req.headers['sec-fetch-site'] === 'cross-site') return res.status(403).json({ error: 'cross_origin', message: 'Cross-site writes are refused.' });
  if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) return res.status(415).json({ error: 'json_required', message: 'Writes require application/json.' });
  next();
}
