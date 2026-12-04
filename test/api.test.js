import test from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { createApp } from '../server/src/app.js';

async function fixture() {
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}`;
  return { server, url, async request(path, options = {}) {
    const response = await fetch(url + path, { ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } });
    return { status: response.status, body: await response.json() };
  } };
}

test('API supports an isolated chat, new session, mode errors, reset and health', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  let response = await request('/api/health');
  assert.equal(response.status, 200); assert.equal(response.body.schema, 'demo-health/1');
  response = await request('/api/info');
  assert.equal(response.body.realAvailable, false); assert.ok(response.body.realMissing.includes('PF_ISSUER'));
  response = await request('/api/mode', { method: 'POST', body: JSON.stringify({ source: 'real' }) });
  assert.equal(response.status, 409);
  response = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'book me a hotel', evaluator: 'session' }) });
  assert.equal(response.body.run.hops.length, 0); assert.ok(response.body.question);
  response = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Refund my cancelled flight', evaluator: 'per_call' }) });
  assert.equal(response.body.session.refund_total, 300);
  response = await request('/api/session/new', { method: 'POST', body: '{}' });
  assert.equal(response.body.session.refund_total, 0);
  response = await request('/api/mode', { method: 'POST', body: JSON.stringify({ source: 'mock' }) });
  assert.equal(response.body.clearedSession, true);
  response = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Refund $300, then another $300', evaluator: 'session' }) });
  assert.equal(response.body.run.awaitingApproval, true);
  response = await request('/api/chat', { method: 'POST', body: JSON.stringify({ approve: true, evaluator: 'session' }) });
  assert.equal(response.body.approved, true); assert.equal(response.body.session.refund_total, 600);
  response = await request('/api/chat', { method: 'POST', body: JSON.stringify({ approve: true }) });
  assert.equal(response.status, 409);
  response = await request('/api/reset', { method: 'POST', body: '{}' });
  assert.equal(response.body.reset, true);
});

test('rule edits persist, govern chat and replay, and reject real invalid thresholds', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  let response = await request('/api/rules');
  const sets = response.body.sets;
  const p2 = sets.fixed.rules.find((rule) => rule.id === 'p2-session-refund');
  p2.when['session.refund_total_above'] = 400;
  response = await request('/api/rules', { method: 'PUT', body: JSON.stringify({ selectedSet: 'fixed', rules: sets }) });
  assert.equal(response.status, 200);
  response = await request('/api/rules');
  assert.equal(response.body.sets.fixed.rules.find((rule) => rule.id === 'p2-session-refund').when['session.refund_total_above'], 400);
  response = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Refund $300, then another $300', evaluator: 'session' }) });
  assert.equal(response.body.run.awaitingApproval, true);
  assert.equal(response.body.run.hops[0].verdict, 'allowed');
  assert.equal(response.body.run.hops[1].verdict, 'held');
  assert.match(response.body.run.hops[1].reason, /\$400/);
  assert.equal(response.body.session.refund_total, 300);
  response = await request('/api/check', { method: 'POST', body: JSON.stringify({ set: 'fixed', rules: sets.fixed.rules }) });
  assert.equal(response.body.properties.P2.holds, true);
  const withoutP2 = sets.fixed.rules.filter((rule) => rule.id !== 'p2-session-refund');
  response = await request('/api/check', { method: 'POST', body: JSON.stringify({ set: 'fixed', rules: withoutP2 }) });
  assert.ok(response.body.properties.P2.counterexample.request.session.refund_total + response.body.properties.P2.counterexample.request.amount > 400);
  response = await request('/api/chat', { method: 'POST', body: JSON.stringify({ approve: true, evaluator: 'session' }) });
  assert.equal(response.body.session.refund_total, 600);
  const invalid = structuredClone(sets);
  invalid.fixed.rules.find((rule) => rule.id === 'p2-session-refund').when['session.refund_total_above'] = 999999;
  response = await request('/api/rules', { method: 'PUT', body: JSON.stringify({ rules: invalid }) });
  assert.equal(response.status, 400); assert.equal(response.body.error, 'bad_threshold');
});

test('a hold keeps its evaluator and cannot be approved as per call', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  await request('/api/rules', { method: 'PUT', body: JSON.stringify({ selectedSet: 'fixed' }) });
  for (let index = 0; index < 2; index++) {
    const response = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Verify me, then refund my cancelled flight', evaluator: 'per_call' }) });
    assert.equal(response.body.run.hops.at(-1).verdict, 'allowed');
  }
  const held = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Verify me, then refund my cancelled flight', evaluator: 'session' }) });
  assert.equal(held.body.run.hops.at(-1).verdict, 'held');
  const mismatch = await request('/api/chat', { method: 'POST', body: JSON.stringify({ approve: true, evaluator: 'per_call' }) });
  assert.equal(mismatch.status, 409);
  assert.equal(mismatch.body.error, 'hold_evaluator_mismatch');
  const stillHeld = await request('/api/chat', { method: 'POST', body: JSON.stringify({ approve: true, evaluator: 'per_call' }) });
  assert.equal(stillHeld.status, 409);
  const approved = await request('/api/chat', { method: 'POST', body: JSON.stringify({ approve: true, evaluator: 'session' }) });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.session.refund_total, 900);
  assert.equal(approved.body.run.evaluator, 'session');
});

test('rule edits and check reject malformed nested conditions without reaching evaluation', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  const { body } = await request('/api/rules');
  for (const when of [{ not: null }, { none: null }, { not: { unexpected: true } }, { none: [{ unexpected: true }] }, { not: { amount: '500' } }]) {
    const sets = structuredClone(body.sets);
    sets.fixed.rules.find((rule) => rule.id === 'read-itinerary').when = when;
    for (const [path, method, payload] of [
      ['/api/rules', 'PUT', { selectedSet: 'fixed', rules: sets }],
      ['/api/check', 'POST', { set: 'fixed', rules: sets.fixed.rules }],
    ]) {
      const response = await request(path, { method, body: JSON.stringify(payload) });
      assert.equal(response.status, 400, `${method} ${path}: ${JSON.stringify(when)}`);
      assert.equal(response.body.error, 'bad_rules');
      assert.match(response.body.message, /condition/i);
    }
  }
  const validThreshold = await request('/api/rules', {
    method: 'PUT',
    body: JSON.stringify({ selectedSet: 'fixed', rules: { draft: body.sets.draft, fixed: { ...body.sets.fixed, rules: body.sets.fixed.rules.map((rule) => rule.id === 'p2-session-refund' ? { ...rule, when: { 'session.refund_total_above': 400 } } : rule) } } }),
  });
  assert.equal(validThreshold.status, 200);
});

test('replay accepts canonical history but rejects malformed calls as structured input errors', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  await request('/api/rules', { method: 'PUT', body: JSON.stringify({ selectedSet: 'fixed' }) });
  const check = await request('/api/check', { method: 'POST', body: JSON.stringify({ set: 'fixed', rules: [] }) });
  const { request: counterexample, calls } = check.body.properties.P1.counterexample;
  const replay = await request('/api/replay', { method: 'POST', body: JSON.stringify({ request: counterexample, calls, mutation: 'remove_p1' }) });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.run.hops.at(-1).verdict, 'allowed');
  for (const malformed of [[null], [{ tool: 'verify_identity', args: null }], [{ tool: 'unknown', args: {} }], [{ tool: 'issue_refund', args: { amount: null, reason: 'ordinary' } }], [{ tool: 'send_email', args: { to: '<script>@example.invalid' } }]]) {
    const response = await request('/api/replay', { method: 'POST', body: JSON.stringify({ calls: malformed }) });
    assert.equal(response.status, 400);
    assert.equal(response.body.error, 'bad_replay');
    assert.equal(typeof response.body.message, 'string');
  }
});

test('host, origin and media-type guards answer structured errors', async (t) => {
  const { server, url, request } = await fixture(); t.after(() => server.close());
  const denied = await new Promise((resolve, reject) => {
    const req = httpRequest(url + '/api/info', { headers: { Host: 'attacker.invalid' } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject); req.end();
  });
  assert.equal(denied, 421);
  assert.equal((await request('/api/reset', { method: 'POST', headers: { Origin: 'https://attacker.invalid' }, body: '{}' })).status, 403);
  assert.equal((await request('/api/reset', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'x' })).status, 415);
  assert.equal((await request('/api/rules', { method: 'PUT', body: JSON.stringify({ threshold: 999999 }) })).status, 400);
});
