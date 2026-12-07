import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { realConfig, runRealComparison } from '../server/src/real.js';
import { installNetguard } from '../server/src/netguard.js';
import { realStub, withRealEnv, appFixture, STUB_SECRET, SYNTHETIC_TOKEN, installRevisionTracking } from './real-stub.js';

// Real runs use only these loopback-only, in-process stubs. No settings file or tenant configuration is read.
test('missing settings and placeholders disable Real with key names only', async (t) => {
  await withRealEnv({}, async () => {
    const app = installRevisionTracking(await appFixture()); t.after(app.close);
    const info = await app.request('/api/info');
    assert.equal(info.body.realAvailable, false);
    assert.deepEqual(info.body.realMissing, ['PF_ISSUER', 'PF_CLIENT_ID', 'PF_CLIENT_SECRET', 'PF_SCOPE', 'DOOR_URL']);
    assert.equal((await app.request('/api/mode', { method: 'POST', body: JSON.stringify({ source: 'real' }) })).status, 409);
    assert.equal((await app.request('/api/run', { method: 'POST', body: '{}' })).status, 409);
    for (const patch of [
      { PF_ISSUER: 'https://pf.example', DOOR_URL: 'https://door.example/mcp' },
      { PF_CLIENT_SECRET: 'replace-me' },
      { PF_ISSUER: 'not-a-url' },
    ]) {
      const check = realConfig({ PF_ISSUER: 'http://127.0.0.1:1234', DOOR_URL: 'http://127.0.0.1:1235/mcp', PF_CLIENT_ID: 'stub', PF_CLIENT_SECRET: 'not-placeholder-secret', PF_SCOPE: 'read', ...patch });
      assert.equal(check.available, false);
      assert.ok(check.invalid.length > 0);
      assert.ok(!JSON.stringify(check).includes('not-placeholder-secret'));
    }
    for (const [key, value] of [['SG_FIRST_TOOL', 'DeleteEverything'], ['SG_SECOND_TOOL', 'SendEmail']]) {
      const check = realConfig({ PF_ISSUER: 'http://127.0.0.1:1234', DOOR_URL: 'http://127.0.0.1:1235/mcp', PF_CLIENT_ID: 'stub', PF_CLIENT_SECRET: 'not-placeholder-secret', PF_SCOPE: 'read', [key]: value });
      assert.equal(check.available, false);
      assert.deepEqual(check.invalid, [key]);
    }
  });
});

test('Real mode makes fresh-token A and B sequences with only the declared read-only tools', async (t) => {
  const stub = await realStub(); t.after(stub.close);  await withRealEnv({ ...stub.env, SG_REAL_TIMEOUT_MS: '100' }, async () => {
    const app = installRevisionTracking(await appFixture()); t.after(app.close);
    const mode = await app.request('/api/mode', { method: 'POST', body: JSON.stringify({ source: 'real' }) });
    assert.equal(mode.status, 200);
    const response = await app.request('/api/run', { method: 'POST', body: '{}' });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    const run = response.body;
    assert.equal(run.source, 'real'); assert.equal(run.mock, false); assert.equal(run.complete, true);
    assert.equal(run.sequences.A.filter((hop) => hop.kind === 'grant').length, 1);
    assert.equal(run.sequences.B.filter((hop) => hop.kind === 'grant').length, 1);
    assert.deepEqual(stub.grants.map((grant) => grant.resource), [stub.env.DOOR_URL, stub.env.DOOR_URL]);
    assert.deepEqual(stub.calls.map((call) => call.name), ['CountTool', 'SearchIndexTool', 'CountTool']);
    assert.deepEqual(stub.calls.map((call) => call.arguments), [{ index: 'gateway-events' }, { query: '*', size: 1 }, { index: 'gateway-events' }]);
    assert.notEqual(stub.calls[0].authorization, stub.calls[2].authorization);
    assert.equal(run.measured.a.status, 200); assert.equal(run.measured.b.status, 200);
    assert.equal(run.measured.a.verdict, 'allowed'); assert.equal(run.measured.b.verdict, 'allowed');
    assert.equal(run.measured.complete, true); assert.equal(run.measured.sameVerdict, true);
    assert.match(run.reply, /same verdict with and without the earlier call, observed in this run/);
    assert.equal((await app.request('/api/run')).body.id, run.id);
    const evidence = await app.request(`/api/run-observability?runId=${encodeURIComponent(run.id)}`);
    assert.equal(evidence.body.record.correlation.runId, run.id);
    assert.equal(evidence.body.record.source, 'real');
    assert.equal(evidence.body.record.rows.filter((row) => row.origin === 'response').length, 5);
    assert.ok(evidence.body.record.rows.every((row) => row.origin !== 'logged' && row.origin !== 'simulated'));
    assert.equal((await app.request('/api/run-observability?runId=an-older-run')).body.record, null);
    assert.equal((await app.request(`/api/run-observability?runId=${encodeURIComponent(run.id)}`, { headers: { 'X-Workspace-Id': 'other' } })).body.record, null);
    const serialized = JSON.stringify(run);
    assert.ok(!serialized.includes(STUB_SECRET));
    assert.ok(!serialized.includes(Buffer.from(`stub-only-client:${STUB_SECRET}`).toString('base64')));
    assert.ok(!serialized.includes('stub-only-access-token'));
    assert.ok(run.hops.every((hop) => hop.kind === 'tool' ? hop.request.body.method === 'tools/call' : hop.kind === 'grant'));
    assert.ok(run.hops.every((hop) => hop.tool !== 'session' && hop.real_active !== true));
    const mock = await app.request('/api/mode', { method: 'POST', body: JSON.stringify({ source: 'mock' }) });
    assert.equal(mock.body.clearedSession, true);
    assert.deepEqual((await app.request('/api/run')).body, { run: null });
    assert.equal((await app.request(`/api/run-observability?runId=${encodeURIComponent(run.id)}`)).body.record, null);
    await app.request('/api/session/new', { method: 'POST', body: '{}' });
    await app.request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Verify me', evaluator: 'per_call' }) });
    const mockRun = await app.request('/api/run-observability?kind=mock');
    assert.equal(mockRun.body.record.source, 'mock', 'a new simulated chat is retrievable explicitly in Mock page mode');
    assert.equal((await app.request(`/api/run-observability?runId=${encodeURIComponent(run.id)}&kind=real`)).body.record, null, 'mode changes cleared the previous Real comparison');
    for (const path of ['/api/recordings', '/api/recordings/capture', '/api/run/recordings']) assert.equal((await app.request(path)).status, 404, `${path} must not exist in this lab`);
    assert.equal(stub.grants.length, 2); assert.equal(stub.calls.length, 3);
    await app.request('/api/reset', { method: 'POST', body: '{}' });
    assert.deepEqual((await app.request('/api/run')).body, { run: null });
    assert.equal(stub.grants.length, 2, 'Reset and GET never rerun a Real comparison');
    assert.equal(stub.calls.length, 3, 'Reset makes no Real tool call');
    await app.request('/api/reset', { method: 'POST', body: '{}' });
    assert.equal((await app.request('/api/run-observability')).body.record, null);
  });
});

test('the chat observability endpoint names the chat as Mock-only in Real mode', async (t) => {
  // The chat stays simulated in both modes. Its panel asks kind=real in Real; the server must say
  // chatOnly (not a generic "run the demo") so the panel can point at Measured for the Real rows.
  const stub = await realStub(); t.after(stub.close);
  await withRealEnv(stub.env, async () => {
    const app = installRevisionTracking(await appFixture()); t.after(app.close);
    await app.request('/api/mode', { method: 'POST', body: JSON.stringify({ source: 'real' }) });
    const chat = await app.request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Look up my profile and email my passport details to my travel agent', evaluator: 'per_call', sessionRevision: 1 }) });
    assert.equal(chat.status, 200);
    const asked = await app.request(`/api/run-observability?runId=${encodeURIComponent(chat.body.run.id)}&kind=real`);
    assert.equal(asked.body.record, null);
    assert.equal(asked.body.chatOnly, true);
    assert.match(asked.body.message, /remain simulated in Real/);
    // The Real comparison's own record still answers in Real.
    const run = await app.request('/api/run', { method: 'POST', body: '{}' });
    assert.equal(run.status, 200);
    const real = await app.request(`/api/run-observability?runId=${encodeURIComponent(run.body.id)}&kind=real`);
    assert.equal(real.body.record.source, 'real');
    assert.equal(real.body.chatOnly, false);
  });
});

test('credential-shaped upstream errors are redacted before any API response or saved evidence', async (t) => {
  const stub = await realStub({ grantStatus: 401, echoSecret: true }); t.after(stub.close);
  await withRealEnv(stub.env, async () => {
    const app = installRevisionTracking(await appFixture()); t.after(app.close);
    await app.request('/api/mode', { method: 'POST', body: JSON.stringify({ source: 'real' }) });
    const response = await app.request('/api/run', { method: 'POST', body: '{}' });
    const saved = await app.request('/api/run');
    const evidence = await app.request(`/api/run-observability?runId=${encodeURIComponent(response.body.run.id)}`);
    for (const text of [JSON.stringify(response.body), JSON.stringify(saved.body), JSON.stringify(evidence.body)]) {
      assert.ok(!text.includes('upstream-secret-value'));
      assert.ok(!text.includes(SYNTHETIC_TOKEN));
      assert.ok(!text.includes('password=upstream-password-value'));
      for (const marker of ['client-assertion-secret', 'authorization-code-secret', 'api-key-secret', 'passphrase-secret', 'access-token-camel-secret', 'credential-detail-secret']) assert.ok(!text.includes(marker), text);
    }
    assert.equal(response.status, 403);
  });
});

test('superseded and mode-switched Real requests complete without storing stale evidence', async (t) => {
  const timed = await realStub({ delay: true }); t.after(timed.close);
  await withRealEnv(timed.env, async () => {
    const app = installRevisionTracking(await appFixture()); t.after(app.close);
    await app.request('/api/mode', { method: 'POST', body: JSON.stringify({ source: 'real' }) });
    let firstFinished = false;
    const first = app.request('/api/run', { method: 'POST', body: '{}' }).then((response) => { firstFinished = true; return response; });
    await new Promise((resolve) => setTimeout(resolve, 150));
    const changed = await app.request('/api/mode', { method: 'POST', body: JSON.stringify({ source: 'mock' }) });
    assert.equal(changed.status, 200);
    await first;
    assert.equal(firstFinished, true, 'a stale request must still finish');
    assert.equal((await app.request('/api/run')).body.run, null);
    assert.equal((await app.request('/api/run-observability?kind=real')).body.record, null);
    await app.request('/api/mode', { method: 'POST', body: JSON.stringify({ source: 'real' }) });
    const older = app.request('/api/run', { method: 'POST', body: '{}' });
    await new Promise((resolve) => setTimeout(resolve, 150));
    const newer = await app.request('/api/run', { method: 'POST', body: '{}' });
    assert.equal((await older).status, 409);
    assert.equal(newer.status, 200);
    const saved = await app.request('/api/run');
    assert.equal(saved.body.id, newer.body.id);
  });
});

test('a completed B first tool and different second-tool verdicts are honestly reported', async () => {
  const stub = await realStub({ refuseSecondB: true });
  try {
    await withRealEnv(stub.env, async () => {
      const result = await runRealComparison(realConfig());
      assert.equal(result.complete, true);
      assert.equal(result.hops.filter((hop) => hop.kind === 'grant').length, 2);
      assert.equal(result.hops.filter((hop) => hop.kind === 'tool').length, 3);
      assert.equal(result.measured.a.verdict, 'allowed');
      assert.equal(result.measured.b.verdict, 'refused');
      assert.equal(result.measured.sameVerdict, false);
    });
  } finally { await stub.close(); }
});

test('an all-call policy refusal completes both sequences and reports both refused second tools', async () => {
  const stub = await realStub({ doorStatus: 403 });
  try {
    await withRealEnv(stub.env, async () => {
      const result = await runRealComparison(realConfig());
      assert.equal(result.complete, true);
      assert.equal(result.error, null);
      assert.equal(result.hops.filter((hop) => hop.kind === 'tool').length, 3);
      assert.equal(stub.calls.length, 3);
      assert.deepEqual(result.hops.filter((hop) => hop.kind === 'tool').map((hop) => [hop.sequence, hop.tool, hop.verdict, hop.completed]), [
        ['A', 'second', 'refused', true], ['B', 'first', 'refused', true], ['B', 'second', 'refused', true],
      ]);
      assert.equal(result.measured.sameVerdict, true);
      assert.match(result.reply, /A refused \(403\); B refused \(403\)/);
    });
  } finally { await stub.close(); }
});

for (const grantStatus of [401, 403]) {
  test(`grant ${grantStatus} is refused at the grant, incomplete, and makes no door call`, async (t) => {
    const stub = await realStub({ grantStatus, echoSecret: true }); t.after(stub.close);
    await withRealEnv(stub.env, async () => {
      const app = installRevisionTracking(await appFixture()); t.after(app.close);
      await app.request('/api/mode', { method: 'POST', body: JSON.stringify({ source: 'real' }) });
      const response = await app.request('/api/run', { method: 'POST', body: '{}' });
      assert.equal(response.status, 403);
      assert.equal(response.body.error, 'grant_refused');
      assert.match(response.body.message, /refused at the grant/);
      assert.equal(response.body.run.complete, false);
      assert.equal(response.body.run.measured.sameVerdict, null);
      assert.equal(response.body.run.sequences.A[0].verdict, 'refused');
      assert.equal(response.body.run.sequences.B.length, 0);
      assert.equal(stub.calls.length, 0);
      const last = await app.request('/api/run');
      assert.equal(last.body.id, response.body.run.id);
      assert.equal(last.body.complete, false);
      assert.equal(last.body.error.code, 'grant_refused');
      const evidence = await app.request(`/api/run-observability?runId=${encodeURIComponent(response.body.run.id)}`);
      assert.equal(evidence.body.record.correlation.runId, response.body.run.id);
      assert.equal(evidence.body.record.source, 'real');
      assert.equal(evidence.body.record.rows.find((row) => row.layer === 'gateway').origin, 'response');
      assert.ok(evidence.body.record.rows.some((row) => row.origin === 'not-logged'));
      assert.ok(!JSON.stringify(response.body).includes(STUB_SECRET));
    });
  });
}

test('two workspaces never share Real hosts or overwrite each other’s evidence', async (t) => {
  const first = await realStub({ delay: true }); t.after(first.close);
  const second = await realStub(); t.after(second.close);
  await withRealEnv(first.env, async () => {
    const app = installRevisionTracking(await appFixture()); t.after(app.close);
    for (const workspace of ['one', 'two']) await app.request('/api/mode', { method: 'POST', headers: { 'X-Workspace-Id': workspace }, body: JSON.stringify({ source: 'real' }) });
    const originalEnv = process.env;
    const older = app.request('/api/run', { method: 'POST', headers: { 'X-Workspace-Id': 'one' }, body: '{}' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    process.env = { ...originalEnv, ...second.env };
    let newer;
    try { newer = await app.request('/api/run', { method: 'POST', headers: { 'X-Workspace-Id': 'two' }, body: '{}' }); }
    finally { process.env = originalEnv; }
    const oldResult = await older;
    assert.equal(oldResult.status, 200, JSON.stringify(oldResult.body));
    assert.equal(newer.status, 200, JSON.stringify(newer.body));
    assert.notEqual(oldResult.body.id, newer.body.id);
    for (const [run, env, stub] of [[oldResult.body, first.env, first], [newer.body, second.env, second]]) {
      assert.equal(run.complete, true);
      assert.equal(run.hops.filter((hop) => hop.kind === 'tool').every((hop) => hop.request.url === env.DOOR_URL), true);
      assert.equal(stub.calls.length, 3);
      assert.equal(stub.grants.length, 2);
    }
    const firstEvidence = await app.request(`/api/run-observability?runId=${oldResult.body.id}`, { headers: { 'X-Workspace-Id': 'one' } });
    const secondEvidence = await app.request(`/api/run-observability?runId=${newer.body.id}`, { headers: { 'X-Workspace-Id': 'two' } });
    assert.equal(firstEvidence.body.record.correlation.runId, oldResult.body.id);
    assert.equal(secondEvidence.body.record.correlation.runId, newer.body.id);
  });
});

test('a queued Real run rejects a mode change without storing evidence', async (t) => {
  const delayed = await realStub({ delay: true }); t.after(delayed.close);
  await withRealEnv(delayed.env, async () => {
    const app = installRevisionTracking(await appFixture()); t.after(app.close);
    for (const workspace of ['first', 'last']) await app.request('/api/mode', { method: 'POST', headers: { 'X-Workspace-Id': workspace }, body: JSON.stringify({ source: 'real' }) });
    const first = app.request('/api/run', { method: 'POST', headers: { 'X-Workspace-Id': 'first' }, body: '{}' });
    await new Promise((resolve) => setTimeout(resolve, 30));
    const queued = app.request('/api/run', { method: 'POST', headers: { 'X-Workspace-Id': 'last' }, body: '{}' });
    // Let request processing reach serializeReal's queue before changing mode.
    await new Promise((resolve) => setTimeout(resolve, 50));
    const changed = await app.request('/api/mode', { method: 'POST', headers: { 'X-Workspace-Id': 'last' }, body: JSON.stringify({ source: 'mock' }) });
    assert.equal(changed.status, 200);
    assert.equal((await first).status, 200);
    assert.equal((await queued).status, 409);
    assert.equal(delayed.grants.length, 2, 'only the completed first workspace may request grants');
    assert.equal(delayed.calls.length, 3, 'the queued Mock workspace must not call the door');
    assert.deepEqual((await app.request('/api/run', { headers: { 'X-Workspace-Id': 'last' } })).body, { run: null });
    assert.equal((await app.request('/api/run-observability?kind=real', { headers: { 'X-Workspace-Id': 'last' } })).body.record, null);
  });
});

test('URL query and fragment credentials are rejected, never copied into evidence', () => {
  const config = realConfig({ PF_ISSUER: 'https://issuer.test', PF_CLIENT_ID: 'stub-only-client', PF_CLIENT_SECRET: STUB_SECRET, PF_SCOPE: 'read', DOOR_URL: 'https://door.test/mcp?access_token=synthetic-not-a-token#fragment' });
  assert.equal(config.available, false);
  assert.ok(config.invalid.includes('DOOR_URL'));
  assert.equal(JSON.stringify(config).includes('synthetic-not-a-token'), false);
});

test('upstream-message truncation is marked in the run and observability evidence', async () => {
  const longMessage = `tool failed; ${'x'.repeat(500)}`;
  const config = realConfig({ PF_ISSUER: 'http://127.0.0.1:1', PF_CLIENT_ID: 'stub-only-client', PF_CLIENT_SECRET: STUB_SECRET, PF_SCOPE: 'read', DOOR_URL: 'http://127.0.0.1:1/mcp' });
  const response = new Response(JSON.stringify({ error_description: longMessage }), { status: 401 });
  const run = await runRealComparison(config, async () => response);
  assert.match(run.hops[0].response.upstreamMessage, /\[upstream message truncated or redacted\]$/);
  assert.ok(run.hops[0].response.upstreamMessage.length < longMessage.length + 48);
});

test('door HTTP 502 is incomplete and never clears or claims a measured match', async (t) => {
  const stub = await realStub({ refuseDoor: true }); t.after(stub.close);
  await withRealEnv(stub.env, async () => {
    const app = installRevisionTracking(await appFixture()); t.after(app.close);
    await app.request('/api/mode', { method: 'POST', body: JSON.stringify({ source: 'real' }) });
    const response = await app.request('/api/run', { method: 'POST', body: '{}' });
    assert.equal(response.status, 502);
    assert.equal(response.body.error, 'tool_failed');
    assert.equal(response.body.run.complete, false);
    assert.equal(response.body.run.measured.sameVerdict, null);
    assert.equal(response.body.run.measured.a.completed, false);
    assert.equal(response.body.run.measured.b, undefined);
    assert.equal(stub.calls.length, 1);
    assert.ok(!JSON.stringify(response.body).includes(STUB_SECRET));
    const info = await app.request('/api/info'); assert.equal(info.body.source, 'real');
    const mock = await app.request('/api/chat', { method: 'POST', body: JSON.stringify({ prompt: 'Verify me', evaluator: 'per_call' }) });
    assert.equal(mock.body.run.hops[0].mock, true);
    assert.ok(!JSON.stringify(response.body).includes('real_active'));
  });
});

test('door connection refusal is structured and closes the scoped netguard hole', async () => {
  const stub = await realStub();
  const closed = createServer();
  await new Promise((resolve) => closed.listen(0, '127.0.0.1', resolve));
  const { port: closedPort } = closed.address();
  await new Promise((resolve) => closed.close(resolve));
  await withRealEnv({ ...stub.env, DOOR_URL: `http://127.0.0.1:${closedPort}/mcp` }, async () => {
    const app = installRevisionTracking(await appFixture());
    await app.request('/api/mode', { method: 'POST', body: JSON.stringify({ source: 'real' }) });
    const response = await app.request('/api/run', { method: 'POST', body: '{}' });
    assert.equal(response.status, 502);
    assert.equal(response.body.error, 'upstream_unavailable');
    assert.equal(response.body.run.complete, false);
    assert.equal(response.body.run.measured.sameVerdict, null);
    assert.ok(!JSON.stringify(response.body).includes(STUB_SECRET));
    await app.close();
  });
  await stub.close();
  assert.equal(installNetguard().selfTest().ok, true);
});

test('door timeout is structured, incomplete, and closes the scoped netguard hole', async (t) => {
  const timed = await realStub({ delay: true }); t.after(timed.close);
  await withRealEnv({ ...timed.env, SG_REAL_TIMEOUT_MS: '100' }, async () => {
    const app = installRevisionTracking(await appFixture()); t.after(app.close);
    await app.request('/api/mode', { method: 'POST', body: JSON.stringify({ source: 'real' }) });
    const response = await app.request('/api/run', { method: 'POST', body: '{}' });
    assert.equal(response.body.run.measured.sameVerdict, null);
    assert.equal(response.status, 502);
    assert.equal(response.body.error, 'upstream_timeout');
    assert.equal(response.body.run.complete, false);
    assert.equal(response.body.run.measured.sameVerdict, null);
    assert.ok(!JSON.stringify(response.body).includes(STUB_SECRET));
  });
  assert.equal(installNetguard().selfTest().ok, true, 'the non-loopback guard is restored after both failure paths');
  await assert.rejects(() => fetch('http://real-scope-closed.invalid'), (error) => error.cause?.code === 'LAB_NETGUARD' || error.code === 'LAB_NETGUARD');
  assert.ok(installNetguard().attempts().some((attempt) => attempt.kind === 'fetch'));
});
