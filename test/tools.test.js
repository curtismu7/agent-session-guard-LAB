import test from 'node:test';
import assert from 'node:assert/strict';
import { PACKS, DEFAULT_PACK, renderText, toolResult } from '../server/src/tools.js';

test('four story packs render every mock result without an undefined cast token', () => {
  assert.equal(DEFAULT_PACK, 'airlines');
  assert.deepEqual(Object.keys(PACKS), ['airlines', 'finance', 'health', 'retail']);
  for (const pack of Object.keys(PACKS)) {
    for (const [tool, args] of [
      ['get_itinerary', {}], ['get_member_profile', {}], ['verify_identity', {}],
      ['issue_refund', { amount: 300 }], ['send_email', { to: `agent@${PACKS[pack].internalDomain}` }],
    ]) {
      const result = toolResult(pack, tool, args);
      assert.equal(renderText('{{itinerary}}', pack), PACKS[pack].itinerary);
      assert.doesNotMatch(JSON.stringify(result), /\{\{[a-zA-Z]+\}\}/);
    }
  }
});

test('unknown tools and malformed arguments never produce a mock result', () => {
  assert.throws(() => toolResult('airlines', 'unknown', {}), /unknown tool/);
  assert.throws(() => toolResult('airlines', 'issue_refund', { amount: -1 }), /amount/);
});
