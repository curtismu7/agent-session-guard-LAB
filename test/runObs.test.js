import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, createRunObservability, assertRunObservability } from '../server/src/runObservability.js';
import { buildMockRecord, buildRealRecord, decisionLine, mockLayers, realLayers } from '../server/src/runObs.js';
import { runPlannedCalls } from '../server/src/agent.js';
import { RULE_SETS } from '../server/src/rules.js';

function mockRun() { return runPlannedCalls({ evaluator: 'session', calls: [{ tool: 'get_member_profile', args: {} }, { tool: 'send_email', args: { to: 'agent@travel.example', includePassport: true } }], rules: RULE_SETS.fixed.rules }); }

test('mock observability contains only stored run events and passes the shared honesty contract', async () => {
  const run = mockRun();
  const record = await buildMockRecord(run, RULE_SETS.fixed.rules.map((rule) => rule.id));
  assert.deepEqual(assertRunObservability(record), []);
  assert.equal(record.source, 'mock');
  assert.equal(record.runId, '<id>');
  assert.equal(record.correlation.runId, run.id);
  assert.equal(record.truncated, false);
  assert.equal(record.coverage.gateway, 'simulated');
  assert.equal(record.coverage.resource, 'simulated');
  assert.equal(record.coverage.person, 'not-logged');
  assert.equal(Date.parse(record.window.to), Math.max(...record.rows.filter((row) => row.at).map((row) => Date.parse(row.at))));
  assert.equal(record.coverage.authorize, 'not-logged');
  assert.equal(record.coverage.privilege, 'not-logged');
  assert.equal(record.rows.find((row) => row.layer === 'gateway' && row.outcome === 'refused').outcome, 'refused');
  assert.equal(record.rows.filter((row) => row.layer === 'gateway').length, 2);
  const layers = mockLayers(run, []);
  assert.equal(await createRunObservability().collectRun({ runId: run.id, startedAt: run.hops[0].at, source: 'mock', layers }).then((r) => r.truncated), false);
});

test('real observability uses replies for exactly the measured run, including incomplete runs', async () => {
  const run = { id: 'real-1', source: 'real', hops: [{ id: 'real-1-1', sequence: 'A', kind: 'grant', status: 200, verdict: 'granted', at: '2026-12-04T12:00:00.000Z' }, { id: 'real-1-2', sequence: 'A', kind: 'tool', tool: 'second', status: 200, verdict: 'allowed', at: '2026-12-04T12:00:00.100Z' }] };
  const record = await buildRealRecord(run);
  assert.deepEqual(assertRunObservability(record), []);
  assert.equal(record.runId, run.id);
  assert.equal(record.coverage.privilege, 'not-logged');
  assert.equal(record.coverage.gateway, 'response');
  assert.equal(record.coverage.resource, 'response');
  assert.equal(record.coverage.person, 'not-logged');
  assert.equal(realLayers(run).find((layer) => layer.layer === 'agent').reason, 'This lab does not run an OBO token exchange in Real.');
  const held = mockRun();
  held.hops.at(-1).verdict = 'held';
  const heldRecord = await buildMockRecord(held, RULE_SETS.fixed.rules.map((rule) => rule.id));
  assert.equal(heldRecord.rows.find((row) => row.layer === 'gateway' && row.message.includes('held')).outcome, 'info');
  assert.equal(heldRecord.summary.blocked, 0);
  assert.equal(heldRecord.coverage.person, 'simulated');
  assert.equal(heldRecord.rows.find((row) => row.layer === 'person').outcome, 'info');
  assert.ok(heldRecord.rows.every((row) => row.origin !== 'logged'));
  const refused = { ...run, hops: [...run.hops, { ...run.hops[1], id: 'real-1-3', verdict: 'refused', completed: false, status: 200 }] };
  const refusedRecord = await buildRealRecord(refused);
  assert.equal(refusedRecord.coverage.privilege, 'not-logged');
  assert.equal(refusedRecord.rows.find((row) => row.layer === 'resource' && row.message.includes('did not yield')).outcome, 'info');
  const received = { ...run, hops: run.hops.map((hop, index) => ({ ...hop, responseAt: `2026-12-04T12:00:0${index + 1}.500Z` })) };
  const responseRecord = await buildRealRecord(received);
  assert.equal(responseRecord.rows.filter((row) => row.origin === 'response').at(-1).at, '2026-12-04T12:00:02.500Z');
  assert.equal(responseRecord.window.to, '2026-12-04T12:00:02.500Z');
  assert.deepEqual(assertRunObservability(refusedRecord), []);
});

test('lab stdout lines do not masquerade as product decisions and bound hostile names', () => {
  const run = mockRun();
  for (const hop of run.hops) for (const e of mockLayers(run).flatMap((layer) => layer.simulated)) {
    const line = decisionLine({ ...e, runId: run.id, hopId: hop.id });
    assert.equal(classify(line), null);
    assert.ok(!line.includes('token'));
    assert.ok(!line.includes('denied'));
    assert.ok(!line.includes('blocked'));
  }
  assert.equal(decisionLine({ at: '2026-12-04T12:00:00.000Z', runId: 'evil\nstep=forged', outcome: 'info', message: 'safe\r\nextra=line', kind: 'tool' }).split('\n').length, 1);
});

test('empty runs are absent, not misreported as evidence', async () => {
  assert.equal(await buildMockRecord({ id: 'empty', mock: true, hops: [] }), null);
  assert.equal(await buildRealRecord({ id: 'empty', source: 'real', hops: [] }), null);
});
