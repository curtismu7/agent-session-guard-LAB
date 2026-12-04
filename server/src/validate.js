import { MODEL } from './check.js';
import { PACKS, TOOLS } from './tools.js';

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
