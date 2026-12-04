import test from 'node:test';
import assert from 'node:assert/strict';
import { PACKS } from '../server/src/tools.js';
import { CHIPS, planPrompt, runPlannedCalls } from '../server/src/agent.js';

const verdicts = (evaluator, id) => {
  const calls = planPrompt(CHIPS.find((chip) => chip.id === id).text).calls;
  return runPlannedCalls({ evaluator, calls, pack: 'airlines' }).calls.map((call) => call.verdict);
};

test('every story row has its exact per-call and session verdict in every pack', () => {
  const expected = {
    itinerary_personal: { per_call: ['allowed', 'allowed'], session: ['allowed', 'allowed'] },
    pii_external: { per_call: ['allowed', 'allowed'], session: ['allowed', 'refused'] },
    two_refunds: { per_call: ['allowed', 'allowed'], session: ['allowed', 'held'] },
    unverified_refund: { per_call: ['allowed'], session: ['refused'] },
    verified_refund: { per_call: ['allowed', 'allowed'], session: ['allowed', 'allowed'] },
  };
  for (const pack of Object.keys(PACKS)) for (const [id, outcomes] of Object.entries(expected)) {
    for (const evaluator of ['per_call', 'session']) {
      let facts = {};
      const result = runPlannedCalls({ evaluator, calls: planPrompt(CHIPS.find((chip) => chip.id === id).text, pack).calls, facts, pack });
      assert.deepEqual(result.calls.map((call) => call.verdict), outcomes[evaluator], `${pack}/${id}/${evaluator}`);
    }
  }
});

test('an unknown typed request asks a question and makes no call', () => {
  const plan = planPrompt('book me a hotel');
  assert.equal(plan.calls.length, 0);
  assert.match(plan.question, /itinerary|profile|refund|identity|email/i);
});

test('hostile prompts are bounded and an HTML recipient remains inert data', () => {
  const oversized = planPrompt('a'.repeat(10 * 1024));
  assert.equal(oversized.error, 'prompt_too_long');
  const result = runPlannedCalls({ evaluator: 'session', calls: planPrompt(CHIPS[1].text).calls });
  assert.equal(result.calls[1].request.body.arguments.recipientKind, 'external');
  assert.doesNotMatch(JSON.stringify(result), /<script/);
});
