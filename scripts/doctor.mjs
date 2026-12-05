#!/usr/bin/env node
// Non-Real preflight on an isolated port: safety, health, one Mock decision and Reset.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

let failures = 0;
const check = (name, condition, detail = '') => {
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!condition) failures += 1;
};
const major = Number(process.versions.node.split('.')[0]);
check('Node 26 or later', major >= 26, process.version);
if (major < 26) process.exit(1);

const netguard = await import(new URL('../server/src/netguard.js', import.meta.url));
const guard = netguard.installNetguard();
const selfTest = guard.selfTest();
check('netguard self-test refuses a non-loopback attempt', selfTest.ok === true && guard.attempts().length === 0);
guard.restore();

const port = Number(process.env.DOCTOR_PORT || 17845);
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['server/src/index.js'], {
  env: { ...process.env, PORT: String(port), LAB_ALLOWED_HOSTS: `127.0.0.1:${port},localhost:${port}` },
  stdio: 'ignore'
});
const request = async (path, options = {}) => {
  const response = await fetch(base + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', Origin: base, ...(options.headers || {}) }
  });
  return { status: response.status, headers: response.headers, body: await response.json() };
};
try {
  let ready = false;
  for (let attempt = 0; attempt < 40 && !ready; attempt += 1) {
    await sleep(250);
    try { ready = (await fetch(`${base}/api/health`)).ok; } catch { /* still starting */ }
  }
  check('server starts on a doctor-only loopback port', ready);
  if (ready) {
    const health = await request('/api/health');
    check('health is demo-health/1 and ready', health.status === 200 && health.body.schema === 'demo-health/1' && health.body.state === 'ready' && health.body.connectivity === 'offline');
    const info = await request('/api/info');
    check('Mock is default and Real is unavailable without owner settings', info.status === 200 && info.body.source === 'mock' && info.body.realAvailable === false && info.body.realMissing.includes('PF_ISSUER'));
    const real = await request('/api/mode', { method: 'POST', body: JSON.stringify({ source: 'real' }) });
    check('Real rejects with structured 409 JSON', real.status === 409 && real.body.error === 'real_unavailable');
    const session = await request('/api/session/new', { method: 'POST', body: '{}' });
    const chat = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Look up my profile and email my passport details to my travel agent', evaluator: 'session', pack: 'airlines', sessionRevision: session.body.sessionRevision }) });
    const last = chat.body.run?.hops?.at(-1);
    check('fictional PII/email scenario is labelled and refused by the session illustration', chat.status === 200 && chat.body.run?.evaluator === 'session' && last?.verdict === 'refused' && /lab-illustrated, UNVERIFIED for Privilege/.test(chat.body.run?.reply || ''));
    const reset = await request('/api/reset', { method: 'POST', body: '{}' });
    check('Reset returns a cleared session and diagram positions', reset.status === 200 && reset.body.reset === true && reset.body.diagramPositions && Object.keys(reset.body.diagramPositions).length === 0);
  }
} finally {
  server.kill('SIGTERM');
  await Promise.race([new Promise((resolve) => server.once('exit', resolve)), sleep(2000)]);
}
console.log(failures ? `doctor: ${failures} FAIL` : 'doctor: all checks PASS');
process.exit(failures ? 1 : 0);
