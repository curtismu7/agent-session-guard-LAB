import test from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { readFileSync } from 'node:fs';
import { createApp } from '../server/src/app.js';

async function fixture() {
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}`;
  const revisions = new Map();
  return { server, url, async request(path, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    const workspace = headers['X-Workspace-Id'] || 'default';
    let requestOptions = options;
    if (['/api/chat', '/api/replay'].includes(path) && options.body) {
      const body = JSON.parse(options.body);
      if (body.sessionRevision === undefined) body.sessionRevision = revisions.get(workspace) || 0;
      requestOptions = { ...options, body: JSON.stringify(body) };
    }
    const response = await fetch(url + path, { ...requestOptions, headers });
    const body = await response.json();
    if (Number.isInteger(body.sessionRevision)) revisions.set(workspace, body.sessionRevision);
    return { status: response.status, body };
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
  assert.equal(response.body.madeCall, false);
  assert.equal(response.body.run.hops.length, 0); assert.ok(response.body.question);
  response = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Refund my cancelled flight', evaluator: 'per_call' }) });
  assert.equal(response.body.session.refund_total, 300);
  response = await request('/api/session/new', { method: 'POST', body: '{}' });
  assert.equal(response.body.session.refund_total, 0);
  response = await request('/api/mode', { method: 'POST', body: JSON.stringify({ source: 'mock' }) });
  assert.equal(response.body.clearedSession, true);
  response = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Refund $300, then another $300', evaluator: 'session' }) });
  assert.equal(response.body.run.awaitingApproval, true);
  response = await request('/api/chat', { method: 'POST', body: JSON.stringify({ approve: true, evaluator: 'session', holdId: response.body.run.id }) });
  assert.equal(response.body.approved, true); assert.equal(response.body.session.refund_total, 600);
  assert.equal(response.body.run.hops.length, 2);
  assert.deepEqual(response.body.run.hops.map((hop) => hop.verdict), ['allowed', 'allowed']);
  assert.match(response.body.run.reply, /allowed 2 calls/);
  response = await request('/api/chat', { method: 'POST', body: JSON.stringify({ approve: true }) });
  assert.equal(response.status, 409);
  response = await request('/api/reset', { method: 'POST', body: '{}' });
  assert.equal(response.body.reset, true);
});

test('chat and replay reject a stale workspace revision without changing fresh facts', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Verify me', evaluator: 'session' }) });
  const beforeReset = await request('/api/replay', { method: 'POST', body: JSON.stringify({ sessionRevision: 0, calls: [{ tool: 'issue_refund', args: { amount: 300, reason: 'ordinary' } }], rules: [] }) });
  assert.equal(beforeReset.status, 200);
  await request('/api/reset', { method: 'POST', body: '{}' });
  const late = await request('/api/replay', { method: 'POST', body: JSON.stringify({ sessionRevision: 1, calls: [{ tool: 'issue_refund', args: { amount: 300, reason: 'ordinary' } }] }) });
  assert.equal(late.status, 409); assert.equal(late.body.error, 'stale_session');
  const fresh = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Verify me', evaluator: 'session' }) });
  assert.equal(fresh.body.session.identity_verified, true);
  assert.equal(fresh.body.session.refund_total, 0, 'a replay rejected after Reset cannot restore its old facts');
  const lateChat = await request('/api/chat', { method: 'POST', body: JSON.stringify({ sessionRevision: 1, prompt: 'Refund my cancelled flight', evaluator: 'session' }) });
  assert.equal(lateChat.status, 409); assert.equal(lateChat.body.error, 'stale_session');
  const current = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Refund my cancelled flight', evaluator: 'session' }) });
  assert.equal(current.body.run.hops[0].verdict, 'allowed', 'late chat did not erase the verified fact');
  assert.equal(fresh.body.sessionRevision, 2);
});

test('a whole-policy edit invalidates the held session and its evidence', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  const held = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Refund $300, then another $300', evaluator: 'session' }) });
  const current = await request('/api/rules');
  const edited = await request('/api/rules', { method: 'PUT', body: JSON.stringify({ rules: current.body.sets, revision: current.body.revision }) });
  assert.equal(edited.body.sessionRevision, 1);
  assert.equal((await request('/api/run-observability?kind=mock')).body.record, null);
  for (const [path, body] of [
    ['/api/chat', { prompt: 'Verify me', evaluator: 'session', sessionRevision: 0 }],
    ['/api/chat', { approve: true, evaluator: 'session', holdId: held.body.run.id, sessionRevision: 0 }],
    ['/api/replay', { calls: [{ tool: 'issue_refund', args: { amount: 300, reason: 'ordinary' } }], sessionRevision: 0 }],
  ]) {
    const result = await request(path, { method: 'POST', body: JSON.stringify(body) });
    assert.equal(result.status, 409);
    assert.equal(result.body.error, 'stale_session');
  }
  const next = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Verify me', evaluator: 'session' }) });
  assert.equal(next.status, 200);
  assert.equal(next.body.sessionRevision, 1);
  assert.equal(next.body.session.pii_read, false);
});

test('hostile replay holds print only original history and one approval log sequence', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  const held = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Refund $300, then another $300', evaluator: 'session' }) });
  const approved = await request('/api/chat', { method: 'POST', body: JSON.stringify({ sessionRevision: 0, approve: true, evaluator: 'session', holdId: held.body.run.id }) });
  assert.equal(approved.status, 200);
  assert.deepEqual(approved.body.run.hops.map((hop) => hop.id), held.body.run.hops.map((hop) => hop.id));
  assert.deepEqual(approved.body.run.hops.map((hop) => hop.at), held.body.run.hops.map((hop) => hop.at));
  assert.equal(approved.body.run.hops[1].heldAt, held.body.run.hops[1].at);
  assert.equal(typeof approved.body.run.hops[1].resume.at, 'string');
  const evidence = await request(`/api/run-observability?runId=${held.body.run.id}&kind=mock`);
  // Approval preserves the two original allowed execution records and appends three resume records.
  assert.deepEqual(evidence.body.record.summary, { allowed: 5, refused: 0, blocked: 0, info: 3, unverified: 0 });
  assert.equal(evidence.body.record.rows.filter((row) => row.layer === 'person').length, 2);
  const resumeAt = approved.body.run.hops[1].resume.at;
  for (const [layer, phrase] of [['gateway', 'After person approval, the lab evaluator permitted'], ['resource', 'After person approval, the in-process mock returned']]) {
    const row = evidence.body.record.rows.find((candidate) => candidate.layer === layer && candidate.message.includes(phrase));
    assert.ok(row, `one resumed ${layer} evidence row`);
    assert.equal(row.outcome, 'allowed');
    assert.equal(row.atExact, resumeAt);
    assert.equal(row.detail.hopId, '<id>-2', 'saved evidence keeps the hop in the redacted run’s lane');
    assert.equal(evidence.body.record.rows.filter((candidate) => candidate.layer === layer && candidate.message.includes(phrase)).length, 1);
  }
  const ids = evidence.body.record.rows.map((row) => `${row.layer}:${row.message}:${row.atExact}`);
  assert.equal(new Set(ids).size, ids.length);
});

test('production serves the built application and history fallback without masking API errors', async (t) => {
  const { server, url, request } = await fixture(); t.after(() => server.close());
  const home = await fetch(`${url}/`);
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type'), /^text\/html/);
  assert.match(await home.text(), /<div id="root"><\/div>/);
  const history = await fetch(`${url}/agent`, { headers: { Accept: 'text/html' } });
  assert.equal(history.status, 200);
  assert.match(history.headers.get('content-type'), /^text\/html/);
  const missing = await request('/api/does-not-exist');
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error, 'not_found');
});

test('rule edits persist, govern chat and replay, and reject real invalid thresholds', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  let response = await request('/api/rules');
  const sets = response.body.sets;
  const p2 = sets.fixed.rules.find((rule) => rule.id === 'p2-session-refund');
  p2.when['session.refund_total_above'] = 400;
  response = await request('/api/rules', { method: 'PUT', body: JSON.stringify({ selectedSet: 'fixed', rules: sets, revision: response.body.revision }) });
  assert.equal(response.status, 200);
  response = await request('/api/rules');
  assert.equal(response.body.sets.fixed.rules.find((rule) => rule.id === 'p2-session-refund').when['session.refund_total_above'], 400);
  response = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Refund $300, then another $300', evaluator: 'session' }) });
  assert.equal(response.body.run.awaitingApproval, true);
  assert.equal(response.body.run.hops[0].verdict, 'allowed');
  assert.equal(response.body.run.hops[1].verdict, 'held');
  assert.match(response.body.run.hops[1].reason, /\$400/);
  assert.equal(response.body.session.refund_total, 300);
  const heldId = response.body.run.id;
  response = await request('/api/check', { method: 'POST', body: JSON.stringify({ set: 'fixed', rules: sets.fixed.rules }) });
  assert.equal(response.body.properties.P2.holds, true);
  const withoutP2 = sets.fixed.rules.filter((rule) => rule.id !== 'p2-session-refund');
  response = await request('/api/check', { method: 'POST', body: JSON.stringify({ set: 'fixed', rules: withoutP2 }) });
  assert.ok(response.body.properties.P2.counterexample.request.session.refund_total + response.body.properties.P2.counterexample.request.amount > 400);
  response = await request('/api/chat', { method: 'POST', body: JSON.stringify({ approve: true, evaluator: 'session', holdId: heldId }) });
  assert.equal(response.body.session.refund_total, 600);
  const invalid = structuredClone(sets);
  invalid.fixed.rules.find((rule) => rule.id === 'p2-session-refund').when['session.refund_total_above'] = 999999;
  response = await request('/api/rules', { method: 'PUT', body: JSON.stringify({ rules: invalid, revision: 2 }) });
  assert.equal(response.status, 400); assert.equal(response.body.error, 'bad_threshold');
});

test('a stale whole-policy snapshot cannot overwrite a newer edit or Reset in the same workspace', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  const initial = await request('/api/rules');
  const older = structuredClone(initial.body.sets);
  older.draft.rules[0].enabled = older.draft.rules[0].enabled === false;
  const newerValue = 400;
  const newer = structuredClone(initial.body.sets);
  newer.fixed.rules.find((rule) => rule.id === 'p2-session-refund').when['session.refund_total_above'] = newerValue;
  const updated = await request('/api/rules', { method: 'PUT', body: JSON.stringify({ rules: newer, revision: initial.body.revision }) });
  assert.equal(updated.status, 200);
  const late = await request('/api/rules', { method: 'PUT', body: JSON.stringify({ rules: older, revision: initial.body.revision }) });
  assert.equal(late.status, 409); assert.equal(late.body.error, 'stale_rules');
  const current = await request('/api/rules');
  assert.equal(current.body.sets.draft.rules[0].enabled, initial.body.sets.draft.rules[0].enabled);
  assert.equal(current.body.sets.fixed.rules.find((rule) => rule.id === 'p2-session-refund').when['session.refund_total_above'], newerValue);
  await request('/api/reset', { method: 'POST', body: '{}' });
  const afterReset = await request('/api/rules');
  assert.equal(current.body.revision, afterReset.body.revision - 1);
  const afterResetEdit = await request('/api/rules', { method: 'PUT', body: JSON.stringify({ selectedSet: 'fixed', revision: afterReset.body.revision }) });
  assert.equal(afterResetEdit.status, 200);
  const lateAfterReusedZero = await request('/api/rules', { method: 'PUT', body: JSON.stringify({ rules: older, revision: initial.body.revision }) });
  assert.equal(lateAfterReusedZero.status, 409);
  const preserved = await request('/api/rules');
  assert.equal(preserved.body.sets.draft.rules[0].enabled, initial.body.sets.draft.rules[0].enabled);
  assert.equal(preserved.body.sets.fixed.rules.find((rule) => rule.id === 'p2-session-refund').when['session.refund_total_above'], 500);
});

test('rules responses include the revision required for ordered whole-policy edits', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  const initial = await request('/api/rules');
  assert.equal(initial.body.revision, 1);
  const updated = await request('/api/rules', { method: 'PUT', body: JSON.stringify({ selectedSet: 'fixed', revision: initial.body.revision }) });
  assert.equal(updated.body.revision, 2);
  assert.equal((await request('/api/rules', { method: 'PUT', body: JSON.stringify({ rules: updated.body.sets, revision: updated.body.revision }) })).body.revision, 3);
  await request('/api/reset', { method: 'POST', body: '{}' });
  const reset = await request('/api/rules');
  assert.equal(reset.body.revision, 4);
});

test('a hold keeps its evaluator and cannot be approved as per call', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  await request('/api/rules', { method: 'PUT', body: JSON.stringify({ selectedSet: 'fixed', revision: 1 }) });
  for (let index = 0; index < 2; index++) {
    const response = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Verify me, then refund my cancelled flight', evaluator: 'per_call' }) });
    assert.equal(response.body.run.hops.at(-1).verdict, 'allowed');
  }
  const held = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Verify me, then refund my cancelled flight', evaluator: 'session' }) });
  assert.equal(held.body.run.hops.at(-1).verdict, 'held');
  const mismatch = await request('/api/chat', { method: 'POST', body: JSON.stringify({ approve: true, evaluator: 'per_call' }) });
  assert.equal(mismatch.status, 409);
  assert.equal(mismatch.body.error, 'hold_evaluator_mismatch');
  await request('/api/session/new', { method: 'POST', body: '{}' });
  const hold = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Refund $300, then another $300', evaluator: 'session' }) });
  const heldId = hold.body.run.id;
  assert.equal(hold.body.run.hops.length, 2);
  assert.deepEqual(hold.body.run.hops.map((hop) => hop.verdict), ['allowed', 'held']);
  const stillHeld = await request('/api/chat', { method: 'POST', body: JSON.stringify({ approve: true, evaluator: 'per_call' }) });
  assert.equal(stillHeld.status, 409);
  const before = await request(`/api/run-observability?runId=${heldId}&kind=mock`);
  const approved = await request('/api/chat', { method: 'POST', body: JSON.stringify({ approve: true, evaluator: 'session', holdId: heldId }) });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.session.refund_total, 600);
  assert.equal(approved.body.run.evaluator, 'session');
  assert.equal(approved.body.run.id, heldId);
  assert.equal(before.body.record.rows.find((row) => row.layer === 'person').outcome, 'info');
  assert.equal(approved.body.run.hops[0].at, hold.body.run.hops[0].at, 'the earlier allowed call keeps its original event time');
  assert.equal(approved.body.run.hops[1].at, hold.body.run.hops[1].at, 'the original gateway/resource history is preserved');
  assert.equal(approved.body.run.hops[1].heldAt, hold.body.run.hops[1].at);
  assert.ok(Date.parse(approved.body.run.hops[1].resume.at) >= Date.parse(approved.body.run.hops[1].at), 'only the genuine approval event receives a later time');
  const after = await request(`/api/run-observability?runId=${heldId}&kind=mock`);
  assert.equal(after.body.record.rows.filter((row) => row.layer === 'person').length, 2);
  assert.equal(after.body.record.rows.filter((row) => row.layer === 'person').at(-1).outcome, 'allowed');
  assert.ok(before.body.record.rows.every((old) => after.body.record.rows.some((row) => old.layer === row.layer && old.at === row.at && old.message === row.message)), 'earlier logged events retain their layer, message and time');
  assert.equal(after.body.record.rows.filter((row) => row.at === approved.body.run.hops[1].resume.at).length, 3, 'approval adds one person and two resumed execution events');
  assert.deepEqual(approved.body.run.hops.map((hop) => hop.verdict), ['allowed', 'allowed']);
  assert.equal(approved.body.run.factsBefore.refund_total, 0);
  assert.deepEqual(approved.body.run.plannedCalls, hold.body.run.plannedCalls);
});

test('approval cannot erase later allowed activity or approve an obsolete hold', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  const held = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Refund $300, then another $300', evaluator: 'session' }) });
  const verified = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Verify me', evaluator: 'session' }) });
  assert.equal(verified.body.session.identity_verified, true);
  const result = await request('/api/chat', { method: 'POST', body: JSON.stringify({ approve: true, evaluator: 'session', holdId: held.body.run.id }) });
  assert.equal(result.status, 409); assert.equal(result.body.error, 'stale_hold');
  const second = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Verify me', evaluator: 'session' }) });
  assert.equal(second.body.session.identity_verified, true);
  await request('/api/session/new', { method: 'POST', body: '{}' });
  const secondRefund = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Refund $300, then another $300', evaluator: 'session' }) });
  const oldApproval = await request('/api/chat', { method: 'POST', body: JSON.stringify({ approve: true, evaluator: 'session', holdId: held.body.run.id }) });
  assert.equal(oldApproval.status, 409); assert.equal(oldApproval.body.error, 'stale_hold');
  const approved = await request('/api/chat', { method: 'POST', body: JSON.stringify({ approve: true, evaluator: 'session', holdId: secondRefund.body.run.id }) });
  assert.equal(approved.status, 200); assert.equal(approved.body.session.refund_total, 600);
  const events = await request(`/api/run-observability?runId=${secondRefund.body.run.id}&kind=mock`);
  const originalHeld = secondRefund.body.run.hops[1];
  const pending = events.body.record.rows.find((row) => row.layer === 'person' && row.outcome === 'info');
  const resumed = events.body.record.rows.find((row) => row.layer === 'person' && row.outcome === 'allowed');
  assert.equal(pending.at, originalHeld.at);
  assert.equal(resumed.at, approved.body.run.hops[1].resume.at);
  assert.ok(Date.parse(resumed.at) >= Date.parse(pending.at));
});

test('a counterexample checked in airlines replays unchanged even after the app selects another pack', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  const rules = await request('/api/rules');
  const checked = await request('/api/check', { method: 'POST', body: JSON.stringify({ set: 'draft', rules: rules.body.sets.draft.rules }) });
  const example = checked.body.properties.P1.counterexample;
  assert.equal(checked.body.pack, 'airlines');
  assert.equal(example.outcome, 'permit');
  assert.equal(example.calls.at(-1).args.to, 'agent@travel.example');
  const replay = await request('/api/replay', { method: 'POST', body: JSON.stringify({ calls: example.calls, request: example.request, rules: rules.body.sets.draft.rules, pack: checked.body.pack, counterexampleOutcome: example.outcome, counterexampleMatches: example.matches, defaultDenied: example.defaultDenied }) });
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.body.run.plannedCalls, example.calls);
  assert.equal(replay.body.run.hops.at(-1).request.body.tool, 'send_email');
  assert.equal(replay.body.run.hops.at(-1).verdict, 'refused');
  const mismatched = await request('/api/replay', { method: 'POST', body: JSON.stringify({ calls: example.calls, request: example.request, rules: rules.body.sets.draft.rules, pack: 'finance', counterexampleOutcome: example.outcome, counterexampleMatches: example.matches, defaultDenied: example.defaultDenied }) });
  assert.equal(mismatched.status, 400);
  assert.equal(mismatched.body.error, 'bad_replay_request');
});

test('selecting a seeded rule set advances session revision before replay', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  const selected = await request('/api/rules', { method: 'PUT', body: JSON.stringify({ selectedSet: 'fixed', revision: 1 }) });
  assert.equal(selected.body.sessionRevision, 1);
  const stale = await request('/api/replay', { method: 'POST', body: JSON.stringify({ sessionRevision: 0, calls: [{ tool: 'verify_identity', args: {} }], rules: [] }) });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error, 'stale_session');
  const fresh = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Verify me', evaluator: 'session' }) });
  assert.equal(fresh.body.sessionRevision, 1);
  assert.equal(fresh.body.session.identity_verified, true);
});

test('replay validates all changes before clearing the session and respects its checked snapshot', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Verify me', evaluator: 'session' }) });
  const rejected = await request('/api/replay', { method: 'POST', body: JSON.stringify({ calls: [{ tool: 'verify_identity', args: {} }], mutation: 'unexpected' }) });
  assert.equal(rejected.status, 400);
  const preserved = await request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Verify me', evaluator: 'session' }) });
  assert.equal(preserved.body.session.identity_verified, true);
  const noRules = await request('/api/replay', { method: 'POST', body: JSON.stringify({ calls: [{ tool: 'get_member_profile', args: {} }, { tool: 'send_email', args: { to: 'agent@travel.example', includePassport: true } }], rules: [] }) });
  assert.equal(noRules.status, 200);
  assert.equal(noRules.body.run.hops[0].verdict, 'refused');
  const canonical = await request('/api/check', { method: 'POST', body: JSON.stringify({ set: 'fixed', rules: [] }) });
  const counterexample = canonical.body.properties.P1.counterexample;
  const conflicting = await request('/api/replay', { method: 'POST', body: JSON.stringify({ calls: counterexample.calls, request: counterexample.request, rules: [], mutation: 'remove_p1' }) });
  assert.equal(conflicting.status, 400); assert.equal(conflicting.body.error, 'bad_replay_mutation');
});

test('rule edits and check reject malformed nested conditions without reaching evaluation', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  const { body } = await request('/api/rules');
  for (const when of [{ not: null }, { none: null }, { not: { unexpected: true } }, { none: [{ unexpected: true }] }, { not: { amount: '500' } }]) {
    const sets = structuredClone(body.sets);
    sets.fixed.rules.find((rule) => rule.id === 'read-itinerary').when = when;
    for (const [path, method, payload] of [
      ['/api/rules', 'PUT', { selectedSet: 'fixed', rules: sets, revision: 1 }],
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
    body: JSON.stringify({ selectedSet: 'fixed', revision: 1, rules: { draft: body.sets.draft, fixed: { ...body.sets.fixed, rules: body.sets.fixed.rules.map((rule) => rule.id === 'p2-session-refund' ? { ...rule, when: { 'session.refund_total_above': 400 } } : rule) } } }),
  });
  assert.equal(validThreshold.status, 200);
});

test('policy check rejects non-array rule payloads before filtering', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  for (const rules of [{}, null, 'fixed']) {
    const response = await request('/api/check', { method: 'POST', body: JSON.stringify({ set: 'fixed', rules }) });
    assert.equal(response.status, 400);
    assert.equal(response.body.error, 'bad_rules');
    assert.equal(typeof response.body.message, 'string');
    assert.ok(!response.body.message.includes('filter'));
  }
});

test('replay accepts canonical history but rejects malformed calls as structured input errors', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  await request('/api/rules', { method: 'PUT', body: JSON.stringify({ selectedSet: 'fixed', revision: 1 }) });
  const check = await request('/api/check', { method: 'POST', body: JSON.stringify({ set: 'fixed', rules: [] }) });
  const { request: counterexample, calls, outcome, matches, defaultDenied } = check.body.properties.P1.counterexample;
  const expected = { request: counterexample, calls, rules: [], counterexampleOutcome: outcome, counterexampleMatches: matches, defaultDenied };
  const implicitActiveRules = await request('/api/replay', { method: 'POST', body: JSON.stringify({ ...expected, rules: undefined }) });
  assert.equal(implicitActiveRules.status, 400, 'a checked empty rule snapshot must not silently switch to the active Fixed policy');
  assert.equal(implicitActiveRules.body.error, 'bad_replay_request');
  const replay = await request('/api/replay', { method: 'POST', body: JSON.stringify(expected) });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.run.hops.at(-1).verdict, 'refused', 'an empty checked policy default-denies the canonical external email');
  const transmuted = await request('/api/replay', { method: 'POST', body: JSON.stringify({ ...expected, calls: calls.map((call) => call.tool === 'send_email' ? { ...call, args: { to: 'attacker@example.invalid' } } : call) }) });
  assert.equal(transmuted.status, 400);
  assert.equal(transmuted.body.error, 'bad_replay_request');
  const differentRules = await request('/api/replay', { method: 'POST', body: JSON.stringify({ ...expected, rules: [], counterexampleOutcome: 'permit', counterexampleMatches: [{ id: 'invented-permit', effect: 'permit' }], defaultDenied: false }) });
  assert.equal(differentRules.status, 400);
  assert.equal(differentRules.body.error, 'bad_replay_request');
  for (const malformed of [[null], [{ tool: 'verify_identity', args: null }], [{ tool: 'unknown', args: {} }], [{ tool: 'issue_refund', args: { amount: null, reason: 'ordinary' } }], [{ tool: 'send_email', args: { to: '<script>@example.invalid' } }]]) {
    const response = await request('/api/replay', { method: 'POST', body: JSON.stringify({ calls: malformed }) });
    assert.equal(response.status, 400);
    assert.equal(response.body.error, 'bad_replay');
    assert.equal(typeof response.body.message, 'string');
  }
});

test('run observability is isolated by run, workspace and mode and clears on Reset', async (t) => {
  const { server, request } = await fixture(); t.after(() => server.close());
  const first = await request('/api/chat', { method: 'POST', headers: { 'X-Workspace-Id': 'first' }, body: JSON.stringify({ prompt: 'Verify me', evaluator: 'per_call' }) });
  const runId = first.body.run.id;
  let response = await request(`/api/run-observability?runId=${encodeURIComponent(runId)}`, { headers: { 'X-Workspace-Id': 'first' } });
  assert.equal(response.status, 200);
  assert.equal(response.body.record.runId, '<id>');
  assert.equal(response.body.record.correlation.runId, runId);
  assert.equal(response.body.record.source, 'mock');
  assert.ok(response.body.record.rows.every((row) => row.origin === 'simulated' || row.origin === 'not-logged'));
  for (const headers of [{ 'X-Workspace-Id': 'second' }, { 'X-Workspace-Id': 'first' }]) {
    const old = await request('/api/run-observability?runId=not-the-current-run', { headers });
    assert.equal(old.body.record, null);
  }
  assert.equal((await request('/api/run-observability?runId=bad%20id')).status, 400);
  assert.equal((await request('/api/run-observability?kind=other')).status, 400);
  assert.equal((await request(`/api/run-observability?runId=${encodeURIComponent(runId)}&kind=real`, { headers: { 'X-Workspace-Id': 'first' } })).body.record, null);
  assert.equal((await request(`/api/run-observability?runId=${encodeURIComponent(runId)}&kind=mock`, { headers: { 'X-Workspace-Id': 'first' } })).body.record.correlation.runId, runId);
  await request('/api/session/new', { method: 'POST', headers: { 'X-Workspace-Id': 'first' } });
  response = await request('/api/run-observability', { headers: { 'X-Workspace-Id': 'first' } });
  assert.equal(response.body.record, null, 'a new session begins no run and cannot inherit older evidence');
  await request('/api/chat', { method: 'POST', headers: { 'X-Workspace-Id': 'first' }, body: JSON.stringify({ prompt: 'Verify me', evaluator: 'session' }) });
  await request('/api/mode', { method: 'POST', headers: { 'X-Workspace-Id': 'first' }, body: JSON.stringify({ source: 'mock' }) });
  assert.equal((await request('/api/run-observability', { headers: { 'X-Workspace-Id': 'first' } })).body.record, null);
  await request('/api/chat', { method: 'POST', headers: { 'X-Workspace-Id': 'first' }, body: JSON.stringify({ prompt: 'Verify me', evaluator: 'per_call' }) });
  await request('/api/reset', { method: 'POST', headers: { 'X-Workspace-Id': 'first' }, body: '{}' });
  assert.equal((await request('/api/run-observability', { headers: { 'X-Workspace-Id': 'first' } })).body.record, null);
  assert.equal((await request('/api/run-observability', { headers: { 'X-Workspace-Id': 'second' } })).body.record, null);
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

test('writes behind the lab-proxy match the browser origin via X-Forwarded-Host', async (t) => {
  const { server, url } = await fixture(); t.after(() => server.close());
  const write = (headers) => new Promise((resolve, reject) => {
    const req = httpRequest(url + '/api/session/new', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject); req.end('{}');
  });
  // The proxy path: Host is the container name, the browser origin is the shared domain, X-Forwarded-Host carries it.
  assert.equal(await write({ Host: 'agent-session-guard-lab.local.ping-devops.com:7845', Origin: 'https://local.ping-devops.com:8443', 'X-Forwarded-Host': 'local.ping-devops.com:8443' }), 200);
  // Same origin claim without the proxy's header is still cross-origin.
  assert.equal(await write({ Host: 'agent-session-guard-lab.local.ping-devops.com:7845', Origin: 'https://local.ping-devops.com:8443' }), 403);
  // A genuine same-origin write from loopback keeps working.
  const { port } = server.address();
  assert.equal(await write({ Origin: `http://127.0.0.1:${port}` }), 200);
});

test('the lab-proxy Host headers answer, not only loopback', async (t) => {
  // The shared proxy sends Host <container-name>.local.ping-devops.com:<container port> on every
  // hop (map $cookie_lab $lab_host); compose's LAB_ALLOWED_HOSTS carries the rest (the browser's
  // :8443 forms and the service-DNS name the start agent uses). defaultAllowedHosts owns the
  // container pair; the compose value must supply the browser pair and service name.
  const { defaultAllowedHosts } = await import('../server/src/guards.js');
  const compose = readFileSync(new URL('../docker-compose.yml', import.meta.url), 'utf8');
  const envLine = compose.split('\n').find((l) => l.includes('LAB_ALLOWED_HOSTS')) || '';
  const allowed = new Set(defaultAllowedHosts(7845).concat(envLine.split('LAB_ALLOWED_HOSTS=')[1]?.split(',').map((h) => h.trim().replace(/,\s*$/, '')) ?? []));
  for (const host of ['agent-session-guard-lab.local.ping-devops.com:7845', 'agent-session-guard-lab.local.ping-devops.com:8443', 'agent-session-guard.local.ping-devops.com:8443', 'agent-session-guard-lab:7845']) {
    assert.ok(allowed.has(host), `allow-list must include ${host}`);
  }
  const { server, url } = await fixture(); t.after(() => server.close());
  const viaProxy = await new Promise((resolve, reject) => {
    const req = httpRequest(url + '/api/health', { headers: { Host: 'agent-session-guard-lab.local.ping-devops.com:7845' } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject); req.end();
  });
  assert.equal(viaProxy, 200);
});
