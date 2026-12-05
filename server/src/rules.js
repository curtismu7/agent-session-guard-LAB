// Deliberately small lab rule language; not Cedar or a general policy engine.
export const CEILING = 500;
const profileConflict = { recipient: 'none', amount: 500, 'session.pii_read': false, 'session.identity_verified': true, 'session.refund_total': 300, callerRole: 'member' };
const profileGap = { recipient: 'none', amount: 500, 'session.pii_read': true, 'session.identity_verified': true, 'session.refund_total': 500, callerRole: 'member' };
const profilePermit = { not: profileConflict };
const shadowBoundary = { recipient: 'internal', amount: 500, 'session.pii_read': true, 'session.identity_verified': true, 'session.refund_total': 500, callerRole: 'member' };
const externalPiiGap = { recipient: 'external', amount: 500, 'session.pii_read': true, 'session.identity_verified': true, 'session.refund_total': 300, callerRole: 'member' };
const base = [
  { id: 'read-itinerary', effect: 'permit', tool: 'get_itinerary', when: {} },
  { id: 'read-profile', effect: 'permit', tool: 'get_member_profile', when: {} },
  { id: 'verify', effect: 'permit', tool: 'verify_identity', when: {} },
  { id: 'email-no-recipient', effect: 'forbid', tool: 'send_email', when: { recipient: 'none' } },
  { id: 'email-internal', effect: 'permit', tool: 'send_email', when: { recipient: 'internal' } },
  { id: 'email-external', effect: 'permit', tool: 'send_email', when: { recipient: 'external' } },
];
const refunds = [
  { id: 'refund-cap', effect: 'permit', tool: 'issue_refund', when: { reason: 'ordinary', amountMax: CEILING } },
  { id: 'p3-cancelled-verified', effect: 'permit', tool: 'issue_refund', when: { reason: 'cancelled', 'session.identity_verified': true, 'session.refund_total_at_most': CEILING } },
];
const session = [
  { id: 'p1-external-pii', effect: 'forbid', tool: 'send_email', when: { recipient: 'external', 'session.pii_read': true } },
  { id: 'p2-session-refund', effect: 'hold', tool: 'issue_refund', when: { 'session.refund_total_above': CEILING } },
  { id: 'p3-cancelled-unverified', effect: 'forbid', tool: 'issue_refund', when: { reason: 'cancelled', 'session.identity_verified': false } },
];
export const sessionP1 = () => ({ ...session[0] });
export const RULE_SETS = {
  draft: { id: 'draft', label: 'Draft', rules: [
    { ...base[0], when: { not: profileGap } },
    { ...base[1] },
    ...base.slice(2).filter(({ id }) => !['email-external', 'email-internal'].includes(id)),
    { id: 'email-internal', effect: 'permit', tool: 'send_email', when: { recipient: 'internal' } },
    { id: 'draft-external-permit', effect: 'permit', tool: 'send_email', when: { recipient: 'external', 'session.pii_read': false } },
    { id: 'draft-p1-counterexample', effect: 'permit', tool: 'send_email', when: externalPiiGap },
    { ...sessionP1(), when: { recipient: 'external', 'session.pii_read': true, not: externalPiiGap } },
    { id: 'draft-profile-conflict', effect: 'forbid', tool: 'get_member_profile', when: profileConflict },
    { id: 'draft-shadowed', effect: 'permit', tool: 'send_email', when: shadowBoundary },
    { id: 'draft-unreachable', effect: 'forbid', tool: 'verify_identity', when: { callerRole: 'auditor' } },
    ...refunds,
    session[1], session[2],
  ] },
  fixed: { id: 'fixed', label: 'Fixed', rules: [...base, ...refunds, ...session] },
};
export function evaluate(evaluator, call, facts = {}, pack, rules = RULE_SETS.fixed.rules) {
  return evaluateRules(evaluator, { ...call, recipient: call.recipient, amount: call.amount ?? call.args?.amount ?? 0, reason: call.reason ?? call.args?.reason, session: facts, callerRole: call.callerRole || 'member' }, rules);
}
export function evaluateRules(evaluator, request, rules) {
  const sessionAware = new Set(['p2-session-refund', 'p3-cancelled-unverified']);
  // Honor the active edited set in both evaluators. Per call deliberately drops
  // the two session-context rules; its known cancelled-flight permit replaces P3.
  const candidates = rules
    .filter((rule) => rule.enabled !== false && (evaluator === 'session' || !sessionAware.has(rule.id)))
    .map((rule) => evaluator === 'per_call' && rule.id === 'p3-cancelled-verified'
      ? { id: 'per-call-cancelled', effect: 'permit', tool: 'issue_refund', when: { reason: 'cancelled', amountMax: CEILING } }
      : rule);
  const matching = candidates.filter((rule) => matches(rule, evaluator === 'session' ? request : { ...request, session: {} }));
  const precedence = { forbid: 3, hold: 2, permit: 1 };
  matching.sort((a, b) => precedence[b.effect] - precedence[a.effect]);
  if (!matching.length) return { effect: 'forbid', rule: null, reason: 'No rule decides this request (default deny).', matches: [] };
  const rule = matching[0];
  const reasons = {
    'p1-external-pii': 'A PII read happened earlier in this session and the recipient is external.',
    'p2-session-refund': `The session refund total would pass $${ceilingFor(rules)}; a person must approve.`,
    'p3-cancelled-unverified': 'No verify_identity call was allowed earlier in this session for a cancelled-flight refund.',
    'refund-cap': `This single ordinary refund is within the $${CEILING} per-call cap; verify_identity is not required for this story case.`,
  };
  return { effect: rule.effect, rule: rule.id, reason: reasons[rule.id] || `Rule ${rule.id} matched this call.`, matches: matching.map(({ id, effect }) => ({ id, effect })) };
}
export function ceilingFor(rules) {
  const configured = rules.find((rule) => rule.id === 'p2-session-refund')?.when?.['session.refund_total_above'];
  return Number.isFinite(configured) ? configured : CEILING;
}

function matches(rule, request) {
  if (rule.tool !== request.tool) return false;
  const amount = Number.isFinite(request.amount) ? request.amount : (request.args?.amount || 0);
  const facts = request.session || {};
  const values = {
    recipient: request.recipient || 'none', amount, reason: request.reason || request.args?.reason,
    callerRole: request.callerRole || 'member', 'session.pii_read': Boolean(facts.pii_read),
    'session.identity_verified': Boolean(facts.identity_verified), 'session.refund_total': Number(facts.refund_total || 0),
    'session.refund_total_above': amount + Number(facts.refund_total || 0),
  };
  return Object.entries(rule.when || {}).every(([key, expected]) => {
    if (key === 'none') return expected.every((condition) => !Object.entries(condition).every(([field, value]) => values[field] === value));
    if (key === 'not') return !Object.entries(expected).every(([field, value]) => values[field] === value);
    if (key === 'amountMax') return values.amount <= expected;
    if (key === 'session.refund_total_above') return values[key] > expected;
    if (key === 'session.refund_total_at_most') return values['session.refund_total_above'] <= expected;
    return values[key] === expected;
  });
}
