import { enumerateRequests } from './check.js';
import { PACKS, TOOLS } from './tools.js';
import { evaluateRules } from './rules.js';

const CONDITION_KEYS = new Set(['recipient', 'amount', 'amountMax', 'reason', 'callerRole', 'session.pii_read', 'session.identity_verified', 'session.refund_total', 'session.refund_total_above', 'session.refund_total_at_most']);
const THRESHOLDS = new Set(['amount', 'amountMax', 'session.refund_total', 'session.refund_total_above', 'session.refund_total_at_most']);
const plainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const validConditionValue = (key, value) => {
  if (THRESHOLDS.has(key)) return Number.isFinite(value) && value >= 0 && value <= 500;
  if (key.startsWith('session.')) return typeof value === 'boolean';
  // Categorical values outside the finite model are editable and make a rule
  // unreachable (the seeded Draft demonstrates this); they still evaluate safely.
  return ['recipient', 'reason', 'callerRole'].includes(key) && typeof value === 'string' && value.length <= 200 && !/[\u0000-\u001f\u202a-\u202e]/.test(value);
};
function validConditions(conditions) {
  return plainObject(conditions) && Object.entries(conditions).every(([key, value]) => CONDITION_KEYS.has(key) && validConditionValue(key, value));
}
export function validateRules(rules) {
  if (!Array.isArray(rules) || rules.length > 100) return 'A rule set must contain at most 100 rules.';
  const ids = new Set();
  for (const rule of rules) {
    if (!plainObject(rule) || typeof rule.id !== 'string' || !/^[A-Za-z0-9._-]{1,80}$/.test(rule.id) || ids.has(rule.id)) return 'Rule ids must be unique, short and safe.';
    ids.add(rule.id);
    if (!['permit', 'forbid', 'hold'].includes(rule.effect) || !TOOLS.includes(rule.tool)) return 'A rule has an unknown effect or tool.';
    if (rule.enabled !== undefined && typeof rule.enabled !== 'boolean') return 'Rule enabled flags must be boolean.';
    if (!plainObject(rule.when)) return 'Rule conditions must be an object.';
    for (const [key, value] of Object.entries(rule.when)) {
      if (key === 'not') { if (!validConditions(value)) return 'A not condition is invalid.'; continue; }
      if (key === 'none') { if (!Array.isArray(value) || value.length > 100 || !value.every(validConditions)) return 'A none condition must be an array of valid conditions.'; continue; }
      if (!CONDITION_KEYS.has(key)) return `Unknown rule condition: ${key}.`;
      if (!validConditionValue(key, value)) return `Invalid value for rule condition: ${key}.`;
    }
  }
  return null;
}
export function validateRuleSets(sets) {
  if (!plainObject(sets)) return 'Rule sets must be an object.';
  for (const id of ['draft', 'fixed']) {
    if (!plainObject(sets[id])) return `Missing rule set ${id}.`;
    const error = validateRules(sets[id].rules);
    if (error) return `${id}: ${error}`;
  }
  return null;
}
export function validateReplay(calls, pack) {
  if (!Array.isArray(calls) || calls.length > 20) return 'A replay must contain at most 20 calls.';
  if (!Object.hasOwn(PACKS, pack)) return 'Unknown story pack.';
  for (const call of calls) {
    if (!plainObject(call) || !TOOLS.includes(call.tool) || !plainObject(call.args)) return 'Every replay call needs a known tool and an arguments object.';
    if (Object.keys(call.args).some((key) => !['to', 'amount', 'reason', 'itinerary', 'includePassport'].includes(key))) return 'Unknown replay argument.';
    if (call.tool === 'issue_refund') {
      if (!Number.isFinite(call.args.amount) || call.args.amount < 0 || call.args.amount > 500 || !['ordinary', 'cancelled'].includes(call.args.reason)) return 'Refund replays need an amount from 0 to 500 and a known reason.';
    } else if (call.tool === 'send_email') {
      if (typeof call.args.to !== 'string' || call.args.to.length > 254 || /^[^\s@<>]+@(?:[A-Za-z0-9-]+\.)+(?:example|invalid)$/i.test(call.args.to) === false) return 'Email replay recipients must be bounded .example or .invalid addresses.';
    } else if (call.tool === 'get_member_profile' || call.tool === 'get_itinerary' || call.tool === 'verify_identity') {
      if (Object.keys(call.args).length !== 0) return 'Read and verification replay calls take no arguments.';
    }
  }
  return null;
}

// Replaying a counterexample must evaluate the complete checked request, not just
// a coincidental cardinality match with an independently supplied call list.
export function validateCheckedReplay({ request, calls, rules, expectedEffect }, pack) {
  if (!plainObject(request || null) || !Array.isArray(rules) || typeof pack !== 'string' || !Object.hasOwn(PACKS, pack)) return 'A checked replay needs its full request, pack and rule snapshot.';
  const canonical = enumerateRequests().some((candidate) => JSON.stringify(candidate) === JSON.stringify(request));
  if (!canonical) return 'A checked replay needs a feasible request from this lab’s declared finite model.';

  const facts = { ...request.session };
  // This is the same allowed-call history the checker supplies for a replay.
  // It need not reproduce an unrelated earlier refusal (for example, an empty
  // policy's default-deny profile read); only the selected final decision must
  // match the checked rule snapshot and outcome.
  const history = [];
  if (facts.pii_read) history.push({ tool: 'get_member_profile', args: {} });
  if (facts.identity_verified) history.push({ tool: 'verify_identity', args: {} });
  for (let remaining = facts.refund_total; remaining > 0; remaining -= 300) history.push({ tool: 'issue_refund', args: { amount: Math.min(300, remaining), reason: 'ordinary' } });
  const expected = [...history, { tool: request.tool, args: callArgs(request, pack) }];
  if (JSON.stringify(calls) !== JSON.stringify(expected)) return 'Replay calls must be the exact history and final call for the checked request.';

  const checkedRequest = { ...request, args: callArgs(request, pack) };
  const actual = evaluateRules('session', checkedRequest, rules);
  if (!plainObject(expectedEffect) || actual.effect !== expectedEffect.effect || JSON.stringify(actual.matches) !== JSON.stringify(expectedEffect.matches)) return 'The checked rule snapshot no longer reproduces the selected counterexample.';
  if (typeof expectedEffect.defaultDenied !== 'boolean' || expectedEffect.defaultDenied !== (actual.matches.length === 0)) return 'The counterexample’s default-deny marker is inconsistent with its checked rules.';
  return null;
}

function callArgs(request, pack) {
  return request.tool === 'issue_refund'
    ? { amount: request.amount, reason: request.reason }
    : request.tool === 'send_email'
      ? { to: request.recipient === 'internal' ? `member@${PACKS[pack].internalDomain}` : PACKS[pack].travelAgent }
      : {};
}
