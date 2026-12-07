import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { PACKS, DEFAULT_PACK, renderText, toolResult } from '../server/src/tools.js';
import { AIRLINE, findRetiredNames, flightNumber } from '../server/src/brand/airlineBrand.js';

test('only the airline pack changes to the shared PingAir cast', () => {
  assert.equal(PACKS.airlines.org, AIRLINE.name);
  assert.equal(PACKS.airlines.internalDomain, `${AIRLINE.host}.example`);
  assert.equal(renderText('{{org}} at {{internalDomain}}', 'airlines'), `${AIRLINE.name} at ${AIRLINE.host}.example`);
  assert.equal(PACKS.airlines.itinerary, `Flight ${flightNumber(104)}, seat 14A`);
  assert.ok(PACKS.airlines.itinerary.startsWith('Flight PGA'));
  assert.deepEqual(findRetiredNames(JSON.stringify(PACKS.airlines)), []);
  assert.deepEqual(Object.fromEntries(Object.entries(PACKS).filter(([pack]) => pack !== 'airlines').map(([pack, values]) => [pack, values.org])), {
    finance: 'Example Bank', health: 'Example Health', retail: 'Example Retail',
  });
});

test('an actual Mock run and the source-authored content/shelf artifacts have no retired airline names', async () => {
  const { runPlannedCalls } = await import('../server/src/agent.js');
  const run = runPlannedCalls({ evaluator: 'per_call', calls: [{ tool: 'get_itinerary', args: {} }], pack: 'airlines', facts: { pii_read: false, identity_verified: false, refund_total: 0, external_sends: 0 }, rules: [{ id: 'read-itinerary', effect: 'permit', tool: 'get_itinerary', when: {} }] });
  assert.equal(run.hops[0].verdict, 'allowed');
  assert.equal(run.mock, true);
  assert.deepEqual(findRetiredNames(JSON.stringify(run)), []);
  for (const file of ['content-pack.json', 'content/customer-story.fixture.json', 'customer.config.example.json', 'docs/shelf-entry.json']) {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.ok(text.includes('PingAir'), file);
    assert.deepEqual(findRetiredNames(text.replaceAll('airguard-fiction', '<stable-glossary-id>')), [], file);
  }
});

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
