import { recipientKind } from './tools.js';
export const EMPTY_FACTS = Object.freeze({ pii_read: false, identity_verified: false, refund_total: 0, external_sends: 0 });
export function newSession(id = 'session-1') { return { id, facts: { ...EMPTY_FACTS }, messages: [], hold: null }; }
export function applyAllowedCall(facts, call, decision, pack = 'airlines') {
  if (decision.effect !== 'permit') return { ...facts };
  const next = { ...facts };
  if (call.tool === 'get_member_profile') next.pii_read = true;
  if (call.tool === 'verify_identity') next.identity_verified = true;
  if (call.tool === 'issue_refund') next.refund_total += call.args.amount;
  if (call.tool === 'send_email' && recipientKind(pack, call.args.to) === 'external') next.external_sends += 1;
  return next;
}
