import { createApp } from './app.js';
const port = Number(process.env.PORT || 7845);
const all = process.env.BIND_ALL === '1';
// BIND_ALL binds every interface by omitting the host argument: under the netguard
// a '0.0.0.0' host argument goes through the patched dns.lookup (0.0.0.0 is not a
// loopback host), which silently prevents the listen handle from surviving.
const host = all ? undefined : '127.0.0.1';
const display = all ? '0.0.0.0' : '127.0.0.1';
createApp().listen(port, host, () => console.log(`agent-session-guard-LAB listening on http://${display}:${port}`));
