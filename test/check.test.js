import test from 'node:test';
import assert from 'node:assert/strict';
import { MODEL, enumerateRequests, checkPolicy } from '../server/src/check.js';
import { RULE_SETS, evaluateRules } from '../server/src/rules.js';
import { runPlannedCalls } from '../server/src/agent.js';

test('request count is exactly the product of all declared finite model dimensions', () => {
  const requests = enumerateRequests();
  const product = Object.values(MODEL).reduce((count, dimension) => count * dimension.length, 1);
  assert.equal(product, 6480);
  assert.deepEqual(MODEL.reason, ['not_applicable', 'ordinary', 'cancelled']);
  assert.equal(requests.length, 2592);
  assert.equal(requests.length, (MODEL.tool.length - 1) * 432 + 2 * 432);
  assert.equal(new Set(requests.map((request) => JSON.stringify(request))).size, requests.length);
});

test('Draft reports one conflict, shadowed rule, unreachable rule and gap; Fixed is clean', () => {
  const draft = checkPolicy(RULE_SETS.draft.rules);
  assert.equal(draft.conflicts.length, 1);
  assert.equal(draft.shadowed.length, 1);
  assert.equal(draft.unreachable.length, 1);
  assert.equal(draft.gaps.length, 1);
  assert.equal(draft.checked, draft.total);
  const fixed = checkPolicy(RULE_SETS.fixed.rules);
  for (const key of ['conflicts', 'shadowed', 'unreachable', 'gaps']) assert.equal(fixed[key].length, 0, key);
  assert.ok(fixed.guardedOverlaps.length > 0);
  assert.ok(fixed.guardedOverlaps.every(({ request, matches }) => request.tool === 'send_email' && matches.some(({ id }) => id === 'p1-external-pii')));
  assert.ok(Object.values(fixed.properties).every((property) => property.holds));
});

test('removing the P1 rule gives a counterexample whose replay allows external email', () => {
  const rules = RULE_SETS.fixed.rules.filter((rule) => rule.id !== 'p1-external-pii');
  const result = checkPolicy(rules);
  assert.equal(result.properties.P1.holds, false);
  const example = result.properties.P1.counterexample;
  assert.equal(example.request.tool, 'send_email');
  assert.equal(example.request.recipient, 'external');
  assert.equal(example.request.session.pii_read, true);
  assert.equal(evaluateRules('session', example.request, RULE_SETS.fixed.rules).effect, 'forbid');
  assert.equal(evaluateRules('session', example.request, rules).effect, 'permit');
  const replay = runPlannedCalls({ evaluator: 'session', calls: example.calls, rules });
  assert.equal(replay.hops.at(-1).verdict, 'allowed');
  assert.equal(replay.hops.at(-1).request.body.tool, 'send_email');
  assert.equal(replay.session.external_sends, 1);
});

test('P1 requires an actually permitted external email, not a hold', () => {
  const rules = RULE_SETS.fixed.rules.map((rule) => rule.id === 'p1-external-pii' ? { ...rule, effect: 'hold' } : rule);
  const result = checkPolicy(rules);
  assert.equal(result.properties.P1.holds, true);
  const request = enumerateRequests().find((candidate) => candidate.tool === 'send_email' && candidate.recipient === 'external' && candidate.session.pii_read);
  const example = { ...request, args: { to: 'agent@travel.example' } };
  const replay = runPlannedCalls({ evaluator: 'session', calls: [{ tool: 'get_member_profile', args: {} }, { tool: 'send_email', args: example.args }], rules });
  assert.equal(replay.hops.at(-1).verdict, 'held');
});

test('Draft execution matches the session policy checked for its conflict and gap', () => {
  const conflict = checkPolicy(RULE_SETS.draft.rules).conflicts[0].request;
  const gap = checkPolicy(RULE_SETS.draft.rules).gaps[0];
  for (const request of [conflict, gap]) {
    const run = runPlannedCalls({ evaluator: 'session', calls: [request], facts: request.session, rules: RULE_SETS.draft.rules });
    assert.equal(run.hops.at(-1).verdict, 'refused', request.tool);
  }
});

test('per-call execution honors operator edits without inheriting session-only holds', () => {
  const calls = [{ tool: 'send_email', args: { to: 'someone@travel.example' } }];
  const refused = runPlannedCalls({ evaluator: 'per_call', calls, facts: {}, rules: RULE_SETS.fixed.rules.filter((rule) => rule.id !== 'email-external') });
  assert.equal(refused.hops.at(-1).verdict, 'refused');
  const permit = runPlannedCalls({ evaluator: 'per_call', calls, facts: {}, rules: RULE_SETS.fixed.rules.concat({ id: 'operator-external', effect: 'permit', tool: 'send_email', when: { recipient: 'external' } }) });
  assert.equal(permit.hops.at(-1).verdict, 'allowed');
  const hold = runPlannedCalls({ evaluator: 'per_call', calls: [{ tool: 'issue_refund', args: { amount: 300, reason: 'ordinary' } }], facts: { refund_total: 400 }, rules: RULE_SETS.fixed.rules });
  assert.equal(hold.hops.at(-1).verdict, 'allowed');
});

test('per-call execution honors a disabled cancelled-refund permit', () => {
  const rules = RULE_SETS.fixed.rules.map((rule) => rule.id === 'p3-cancelled-verified' ? { ...rule, enabled: false } : rule);
  const calls = [{ tool: 'issue_refund', args: { amount: 300, reason: 'cancelled' } }];
  const run = runPlannedCalls({ evaluator: 'per_call', calls, facts: {}, rules });
  assert.equal(run.hops.at(-1).verdict, 'refused');
});

test('switching off every rule reports every request as a gap and all properties violated', () => {
  for (const rules of [[], RULE_SETS.fixed.rules.map((rule) => ({ ...rule, enabled: false }))]) {
    const result = checkPolicy(rules);
    assert.equal(result.gaps.length, result.total);
    assert.ok(Object.values(result.properties).every((property) => !property.holds && property.counterexample));
    assert.equal(result.unreachable.length, 0);
    assert.equal(result.shadowed.length, 0);
  }
});

test('protected overlap treatment is narrow and unguarded overlaps remain conflicts', () => {
  const rules = [
    { id: 'broad', effect: 'permit', tool: 'get_itinerary', when: {} },
    { id: 'block', effect: 'forbid', tool: 'get_itinerary', when: { recipient: 'external' } },
  ];
  const result = checkPolicy(rules);
  assert.equal(result.conflicts.length, MODEL.recipient.filter((recipient) => recipient === 'external').length * MODEL.amount.length * MODEL.pii_read.length * MODEL.identity_verified.length * MODEL.refund_total.length * MODEL.callerRole.length);
  assert.equal(result.guardedOverlaps.length, 0);
});

test('only the exact external permit and structural P1 guard pair is protected', () => {
  const pair = [
    { id: 'renamed-permit', effect: 'permit', tool: 'send_email', when: { recipient: 'external' } },
    { id: 'renamed-guard', effect: 'forbid', tool: 'send_email', when: { recipient: 'external', 'session.pii_read': true } },
  ];
  assert.equal(checkPolicy(pair).conflicts.length, 0);
  assert.equal(checkPolicy(pair).guardedOverlaps.length, 72);
  const unrelated = [...pair, { id: 'second-permit', effect: 'permit', tool: 'send_email', when: { recipient: 'external' } }];
  assert.equal(checkPolicy(unrelated).conflicts.length, 72);
  const spoofed = [{ id: 'p1-external-pii', effect: 'permit', tool: 'send_email', when: {} }, { id: 'other', effect: 'forbid', tool: 'send_email', when: {} }];
  assert.ok(checkPolicy(spoofed).conflicts.length > 0);
  assert.equal(checkPolicy(spoofed).guardedOverlaps.length, 0);
});

test('rule evaluation gives forbid precedence over permit and hold', () => {
  const request = { tool: 'send_email', recipient: 'external', amount: 500, session: { pii_read: true, identity_verified: false, refund_total: 0, external_sends: 0 }, callerRole: 'member' };
  assert.equal(evaluateRules('session', request, RULE_SETS.draft.rules).effect, 'forbid');
});
