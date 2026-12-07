import http from 'node:http';

export const STUB_SECRET = 'test-only-secret-not-for-a-tenant';
const TOKEN = 'stub-only-access-token';
// Synthetic, unsigned marker used only to verify response redaction; not an issued credential.
export const SYNTHETIC_TOKEN = ['synthetic', 'redaction', 'marker'].join('.');

async function listener(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
}

const body = async (req) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
};
const close = (server) => new Promise((resolve, reject) => {
  if (!server.listening) return resolve();
  server.closeAllConnections();
  server.close((error) => error ? reject(error) : resolve());
});

const revisions = new WeakMap();
// The shared stub tracks revisions independently for every workspace.
export function installRevisionTracking(app) {
  if (revisions.has(app)) return app;
  revisions.set(app, new Map());
  const request = app.request.bind(app);
  app.request = async (path, options = {}) => {
    const workspace = options.headers?.['X-Workspace-Id'] || 'default';
    if (['/api/chat', '/api/replay'].includes(path) && options.body) {
      const body = JSON.parse(options.body);
      if (body.sessionRevision === undefined) body.sessionRevision = revisions.get(app).get(workspace) || 0;
      options = { ...options, body: JSON.stringify(body) };
    }
    const result = await request(path, options);
    if (Number.isInteger(result.body?.sessionRevision)) revisions.get(app).set(workspace, result.body.sessionRevision);
    return result;
  };
  return app;
}

export async function realStub({ doorStatus = 200, grantStatus = 200, refuseDoor = false, refuseSecondB = false, echoSecret = false, delay = false } = {}) {
  const calls = [];
  const grants = [];
  const door = await listener(async (req, res) => {
    if (req.method !== 'POST') { res.writeHead(405, { 'content-type': 'application/json' }); res.end('{"error":"POST only"}'); return; }
    req.on('aborted', () => {});
    if (!res.listenerCount('close')) res.on('close', () => {});
    const payload = JSON.parse(await body(req));
    calls.push({ name: payload.params?.name, arguments: payload.params?.arguments, authorization: req.headers.authorization });
    const refused = refuseSecondB && payload.params?.name === 'CountTool' && calls.length === 3;
    if (delay) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 500);
        req.once('aborted', () => { clearTimeout(timer); resolve(); });
      });
    }
    if (res.destroyed) return;
    res.writeHead(refuseDoor ? 502 : refused ? 403 : doorStatus, { 'content-type': 'application/json' });
    res.end(JSON.stringify(refuseDoor ? { error: 'bad_gateway' } : refused ? { jsonrpc: '2.0', id: payload.id, error: { code: -32000, message: 'action denied by policy: stub refusal' } } : { jsonrpc: '2.0', id: payload.id, result: { content: [{ type: 'text', text: 'stub tool reply' }] } }));
  });
  const issuer = await listener(async (req, res) => {
    const form = new URLSearchParams(await body(req));
    grants.push({ path: req.url, grant: form.get('grant_type'), scope: form.get('scope'), audience: form.get('audience'), resource: form.get('resource') });
    res.writeHead(grantStatus, { 'content-type': 'application/json' });
    res.end(JSON.stringify(grantStatus === 200 ? { access_token: `${TOKEN}-${grants.length}`, token_type: 'Bearer' } : { error: 'access_denied', error_description: echoSecret ? `stub token refusal ${STUB_SECRET}; access_token=upstream-secret-value; password=upstream-password-value; credential=${SYNTHETIC_TOKEN}; client_assertion=client-assertion-secret; code=authorization-code-secret; api_key=api-key-secret; passphrase=passphrase-secret; accessToken=access-token-camel-secret; detail=credential-detail-secret` : 'stub token refusal' }));
  });
  const origin = (server) => `http://127.0.0.1:${server.address().port}`;
  for (const server of [door, issuer]) server.keepAliveTimeout = 10;
  return {
    calls, grants,
    env: { PF_ISSUER: origin(issuer), DOOR_URL: `${origin(door)}/mcp`, PF_CLIENT_ID: 'stub-only-client', PF_CLIENT_SECRET: STUB_SECRET, PF_SCOPE: 'stub:read' },
    async close() { door.closeAllConnections(); issuer.closeAllConnections(); await close(door); await close(issuer); },
  };
}

export function withRealEnv(env, run) {
  const names = ['PF_ISSUER', 'DOOR_URL', 'PF_CLIENT_ID', 'PF_CLIENT_SECRET', 'PF_SCOPE', 'SG_FIRST_TOOL', 'SG_SECOND_TOOL', 'SG_REAL_TIMEOUT_MS'];
  const saved = Object.fromEntries(names.map((key) => [key, process.env[key]]));
  for (const key of names) delete process.env[key];
  Object.assign(process.env, env);
  return Promise.resolve().then(run).finally(() => {
    for (const key of names) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });
}

export async function appFixture() {
  const { createApp } = await import('../server/src/app.js');
  const server = await listener(createApp());
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    async request(path, options = {}) {
      const response = await fetch(base + path, { ...options, headers: { 'content-type': 'application/json', ...(options.headers || {}) } });
      return { status: response.status, body: await response.json() };
    },
    close: () => close(server),
  };
}
