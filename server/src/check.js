import { ceilingFor, evaluateRules } from './rules.js';
function exactCondition(rule, expected) {
  return JSON.stringify(rule.when || {}) === JSON.stringify(expected);
}
function isGuardedOverlap({ request, matches, rules }) {
  if (request.tool !== 'send_email' || request.recipient !== 'external' || !request.session.pii_read) return false;
  const permits = matches.filter(({ effect }) => effect === 'permit').map(({ id }) => rules.find((rule) => rule.id === id));
  const forbids = matches.filter(({ effect }) => effect === 'forbid').map(({ id }) => rules.find((rule) => rule.id === id));
  // One approved relationship: the broad external-email allow guarded by exactly
  // P1's external + earlier-PII forbid. An additional allow or forbid is a defect.
  return permits.length === 1 && forbids.length === 1
    && exactCondition(permits[0], { recipient: 'external' })
    && exactCondition(forbids[0], { recipient: 'external', 'session.pii_read': true });
}
export const MODEL = Object.freeze({
  tool: ['get_itinerary', 'get_member_profile', 'verify_identity', 'issue_refund', 'send_email'],
  recipient: ['none', 'internal', 'external'], amount: [0, 300, 500], pii_read: [false, true],
  identity_verified: [false, true], refund_total: [0, 300, 500], callerRole: ['member', 'operator', 'admin', 'guest'], reason: ['not_applicable', 'ordinary', 'cancelled'],
});
export const CHECK_HONESTY = "Checked every request in this lab's model. The AWS announcement describes formal automated reasoning over the policy set and possible call histories; this lab does not do that.";
export function enumerateRequests() {
  const requests = [];
  for (const tool of MODEL.tool) for (const recipient of MODEL.recipient) for (const amount of MODEL.amount) for (const pii_read of MODEL.pii_read) for (const identity_verified of MODEL.identity_verified) for (const refund_total of MODEL.refund_total) for (const callerRole of MODEL.callerRole) for (const reason of MODEL.reason) {
    if (tool === 'issue_refund' ? reason === 'not_applicable' : reason !== 'not_applicable') continue;
    requests.push({ tool, recipient, amount, args: { ...(tool === 'issue_refund' ? { amount, reason } : {}), ...(tool === 'send_email' ? { to: `${recipient}.example` } : {}) }, callerRole, reason, session: { pii_read, identity_verified, refund_total, refund_total_bucket: refund_total, external_sends: 0 } });
  }
  return requests;
}
export function checkPolicy(rules) {
  const activeRules = rules.filter((rule) => rule.enabled !== false);
  const requests = enumerateRequests();
  const outcomes = requests.map((request) => ({ request, ...evaluateRules('session', request, activeRules) }));
  const ceiling = ceilingFor(activeRules);
  const overlaps = outcomes.filter(({ matches }) => matches.some((rule) => rule.effect === 'permit') && matches.some((rule) => rule.effect === 'forbid')).map((overlap) => ({ ...overlap, rules: activeRules }));
  const guardedOverlaps = overlaps.filter(isGuardedOverlap);
  const conflicts = overlaps.filter((overlap) => !isGuardedOverlap(overlap));
  const gaps = outcomes.filter(({ matches }) => !matches.length);
  const unreachable = activeRules.filter((rule) => !outcomes.some(({ matches }) => matches.some((match) => match.id === rule.id))).map(({ id }) => id);
  const shadowed = activeRules.filter((rule) => !unreachable.includes(rule.id) && outcomes.every(({ request }, index) => {
    const without = evaluateRules('session', request, activeRules.filter((candidate) => candidate !== rule));
    return outcomes[index].effect === without.effect && outcomes[index].matches.length > 0 === (without.matches.length > 0);
  })).map(({ id }) => id);
  return { total: requests.length, checked: outcomes.length, honesty: CHECK_HONESTY, pack: 'airlines',
    conflicts: conflicts.map(({ request, matches }) => ({ request, matches })),
    guardedOverlaps: guardedOverlaps.map(({ request, matches }) => ({ request, matches })), shadowed, unreachable, gaps: gaps.map(({ request }) => request),
    properties: { P1: property(outcomes, 'P1'), P2: property(outcomes, 'P2', ceiling), P3: property(outcomes, 'P3') },
  };
}
function property(outcomes, id, ceiling = 500) {
  const broken = outcomes.find(({ request, effect, matches }) => {
    if (id === 'P1') return request.tool === 'send_email' && request.recipient === 'external' && request.session.pii_read && (effect === 'permit' || !matches.length);
    if (id === 'P2') return request.tool === 'issue_refund' && request.session.refund_total + request.amount > ceiling && (effect !== 'forbid' && effect !== 'hold' || !matches.length);
    return request.tool === 'issue_refund' && request.reason === 'cancelled' && !request.session.identity_verified && (effect === 'permit' || !matches.length);
  });
  return { holds: !broken, counterexample: broken ? { ...replayFor(broken.request), outcome: broken.effect, matches: broken.matches, defaultDenied: !broken.matches.length } : null };
}
function replayFor(request) {
  const history = [];
  if (request.session.pii_read) history.push({ tool: 'get_member_profile', args: {} });
  if (request.session.identity_verified) history.push({ tool: 'verify_identity', args: {} });
  for (let remaining = request.session.refund_total; remaining > 0; remaining -= 300) history.push({ tool: 'issue_refund', args: { amount: Math.min(300, remaining), reason: 'ordinary' } });
  const args = request.tool === 'issue_refund' ? { amount: request.amount, reason: request.reason } : request.tool === 'send_email' ? { to: 'agent@travel.example' } : {};
  return { request, history, calls: [...history, { tool: request.tool, args }], explanation: 'Replay these allowed calls in With session context, then inspect the final decision.' };
}
