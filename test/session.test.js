import test from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_FACTS, applyAllowedCall, newSession } from '../server/src/session.js';

test('facts derive only from allowed calls, and a new session clears every fact', () => {
  let facts = { ...EMPTY_FACTS };
  facts = applyAllowedCall(facts, { tool: 'get_member_profile', args: {} }, { effect: 'forbid' });
  assert.deepEqual(facts, EMPTY_FACTS);
  facts = applyAllowedCall(facts, { tool: 'get_member_profile', args: {} }, { effect: 'permit' });
  assert.equal(facts.pii_read, true);
  facts = applyAllowedCall(facts, { tool: 'issue_refund', args: { amount: 300 } }, { effect: 'permit' });
  assert.equal(facts.refund_total, 300);
  facts = applyAllowedCall(facts, { tool: 'issue_refund', args: { amount: 300 } }, { effect: 'hold' });
  assert.equal(facts.refund_total, 300);
  facts = applyAllowedCall(facts, { tool: 'send_email', args: { to: 'travel@other.example' } }, { effect: 'permit' });
  facts = applyAllowedCall(facts, { tool: 'verify_identity', args: {} }, { effect: 'permit' });
  assert.equal(facts.external_sends, 1);
  assert.equal(facts.identity_verified, true);
  assert.deepEqual(newSession().facts, EMPTY_FACTS);
});
