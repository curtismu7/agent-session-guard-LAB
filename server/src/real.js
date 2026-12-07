import { randomUUID, createHash } from 'node:crypto';
import { isLoopbackHost } from './safety.js';

export const REQUIRED_REAL_KEYS = ['PF_ISSUER', 'PF_CLIENT_ID', 'PF_CLIENT_SECRET', 'PF_SCOPE', 'DOOR_URL'];
const PLACEHOLDER = /^(?:replace-me|agent-client-example)$/i;
// Test-only timeout override; owner Real runs keep the bounded default.
const timeoutMs = (env) => env.SG_REAL_TIMEOUT_MS === '100' ? 100 : 5000;
const MAX_BYTES = 256 * 1024;

// Only the two owner-declared read-only tools are accepted. Defaults and arguments follow cedar-in-privilege-LAB.
export function toolArguments(tool) {
  return tool === 'SearchIndexTool' ? { query: '*', size: 1 } : { index: 'gateway-events' };
}

export function realConfig(env = process.env) {
  const values = Object.fromEntries(REQUIRED_REAL_KEYS.map((key) => [key, String(env[key] ?? '').trim()]));
  const missing = REQUIRED_REAL_KEYS.filter((key) => !values[key]);
  const invalid = [];
  for (const key of ['PF_ISSUER', 'DOOR_URL']) {
    if (!values[key]) continue;
    try {
      const url = new URL(values[key]);
      if (url.username || url.password || url.search || url.hash) invalid.push(key);
      else if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopbackHost(url.hostname))) invalid.push(key);
      else if (/(^|\.)(?:example|invalid)$/i.test(url.hostname)) invalid.push(key);
    } catch { invalid.push(key); }
  }
  if (values.PF_CLIENT_ID && PLACEHOLDER.test(values.PF_CLIENT_ID)) invalid.push('PF_CLIENT_ID');
  if (values.PF_CLIENT_SECRET && PLACEHOLDER.test(values.PF_CLIENT_SECRET)) invalid.push('PF_CLIENT_SECRET');
  if (values.PF_SCOPE && values.PF_SCOPE.split(/\s+/).some((word) => PLACEHOLDER.test(word))) invalid.push('PF_SCOPE');
  if (missing.length || invalid.length) return { available: false, missing, invalid };
  const first = String(env.SG_FIRST_TOOL ?? '').trim() || 'SearchIndexTool';
  const second = String(env.SG_SECOND_TOOL ?? '').trim() || 'CountTool';
  if (!['SearchIndexTool', 'CountTool'].includes(first)) invalid.push('SG_FIRST_TOOL');
  if (!['SearchIndexTool', 'CountTool'].includes(second)) invalid.push('SG_SECOND_TOOL');
  if (invalid.length) return { available: false, missing, invalid };
  return { available: true, missing, invalid, env: { ...values, SG_FIRST_TOOL: first, SG_SECOND_TOOL: second, SG_REAL_TIMEOUT_MS: env.SG_REAL_TIMEOUT_MS } };
}

export function realInfo(config) {
  return { available: config.available, missing: config.missing, invalid: config.invalid };
}

const redact = (text, secrets) => {
  let safe = String(text ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, ' ');
  const forms = new Set();
  for (const value of secrets) {
    if (!value || String(value).length < 4) continue;
    const b64 = Buffer.from(String(value)).toString('base64');
    forms.add(String(value)); forms.add(encodeURIComponent(String(value))); forms.add(b64); forms.add(b64.replace(/=+$/, ''));
  }
  for (const form of [...forms].sort((a, b) => b.length - a.length)) safe = safe.split(form).join('<redacted>');
  return safe
    .replace(/\b(?:Bearer|Basic|ApiKey|DPoP)\s+[^\s"',;]+/gi, '<redacted>')
    .replace(/\b(?:client_assertion|api[-_]?key|passphrase|code|[A-Za-z][A-Za-z0-9_-]*?(?:[Tt]oken|[Ss]ecret|[Pp]assword|[Cc]redential|[Aa]ssertion|[Pp]assphrase|[Kk]ey)s?)\s*(?:=|:)\s*[^\r\n]*/gi, 'upstream details redacted')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '<redacted>')
    .slice(0, 300);
};
const boundedMessage = (value, secrets) => {
  const redacted = redact(value, secrets);
  return redacted.length < String(value ?? '').length ? `${redacted} [upstream message truncated or redacted]` : redacted;
};

function parseMcp(text) {
  try { return JSON.parse(text); } catch { /* Some doors use an SSE response. */ }
  const frames = [];
  for (const block of String(text).split(/\r?\n\r?\n/)) {
    const data = block.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).replace(/^ /, ''));
    if (!data.length) continue;
    try { frames.push(JSON.parse(data.join('\n'))); } catch { /* Ignore notifications or unreadable frames. */ }
  }
  return [...frames].reverse().find((frame) => frame && typeof frame === 'object' && ('result' in frame || 'error' in frame)) || null;
}

async function post(url, headers, body, fetchImpl, timeout) {
  const response = await fetchImpl(url, { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(timeout) });
  const reader = response.body?.getReader();
  if (!reader) return { status: response.status, text: '' };
  const chunks = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > MAX_BYTES) { await reader.cancel(); throw new Error('upstream reply exceeded the size cap'); }
    chunks.push(value);
  }
  return { status: response.status, text: Buffer.concat(chunks).toString('utf8') };
}

const traceparent = (id, name) => `00-${createHash('sha256').update(id).digest('hex').slice(0, 32)}-${createHash('sha256').update(name).digest('hex').slice(0, 16)}-01`;

function exchange({ id, sequence, kind, tool, url, requestBody, status, body, failure, upstreamMessage, at, responseAt }) {
  const request = { method: 'POST', url, headers: { 'content-type': kind === 'grant' ? 'application/x-www-form-urlencoded' : 'application/json', authorization: '<redacted>' }, ...(kind === 'grant' ? {} : { body: requestBody }) };
  const base = { id, sequence, kind, tool, source: 'real', mock: false, kindLabel: kind === 'grant' ? 'Fresh token grant' : 'Read-only door tool call', traceparent: traceparent(id, `${sequence}-${kind}`), at, responseAt: responseAt || new Date().toISOString() };
  if (failure) return { ...base, completed: false, status: null, request, failure };
  let verdict = 'error';
  let completed = false;
  if (kind === 'grant') {
    completed = status === 200 && typeof body?.access_token === 'string' && body.access_token.length > 0;
    verdict = completed ? 'granted' : [401, 403].includes(status) ? 'refused' : 'error';
  } else {
    const message = typeof body?.error?.message === 'string' ? body.error.message : '';
    if (/denied by policy/i.test(message)) { verdict = 'refused'; completed = true; }
    else if ([401, 403].includes(status)) { verdict = 'refused'; completed = true; }
    else if (status >= 200 && status < 300 && body && typeof body === 'object' && body.result !== undefined && !body.error) { verdict = 'allowed'; completed = true; }
    // Unclassified errors and upstream 5xx replies are not policy verdicts.
  }
  return { ...base, completed, status, verdict, request, response: { status, jsonRpc: body?.error ? { error: { code: body.error.code ?? null } } : body?.result !== undefined ? { resultReceived: true } : null, upstreamMessage } };
}

function comparison(runs) {
  const secondOf = (sequence) => [...runs].reverse().find((hop) => hop.sequence === sequence && hop.kind === 'tool' && hop.tool === 'second');
  const a = secondOf('A');
  const b = secondOf('B');
  return { complete: Boolean(a?.completed && b?.completed), sameVerdict: a?.completed && b?.completed ? a.verdict === b.verdict : null, a, b };
}

export async function runRealComparison(config, fetchImpl = globalThis.fetch) {
  if (!config.available) throw new Error('Real settings are unavailable.');
  const { env } = config;
  const secret = env.PF_CLIENT_SECRET;
  const secrets = [secret, Buffer.from(`${env.PF_CLIENT_ID}:${secret}`).toString('base64')];
  const runId = randomUUID();
  const hops = [];
  let failed = null;
  const tokenUrl = new URL('/as/token.oauth2', env.PF_ISSUER).toString();
  const invoke = async (sequence, kind, tool, url, headers, body) => {
    if (failed) return;
    const at = new Date().toISOString();
    const id = `${runId}-${hops.length + 1}`;
    try {
      const result = await post(url, { ...headers, ...(env.SG_REAL_TIMEOUT_MS === '100' ? { connection: 'close' } : {}), traceparent: traceparent(id, `${sequence}-${kind}`) }, body, fetchImpl, timeoutMs(env));
      const responseAt = new Date().toISOString();
      const parsed = parseMcp(result.text);
      const upstreamMessage = parsed?.error_description || parsed?.error?.message || parsed?.error || (result.status >= 400 ? `HTTP ${result.status}` : parsed ? '' : 'No JSON-RPC result in the upstream response.');
      const record = exchange({ id, sequence, kind, tool, url, requestBody: kind === 'grant' ? null : JSON.parse(body), status: result.status, body: parsed, upstreamMessage: boundedMessage(upstreamMessage, secrets), at, responseAt });
      hops.push(record);
      if (kind === 'grant') {
        if (!record.completed) {
          failed = { code: [401, 403].includes(record.status) ? 'grant_refused' : 'grant_unavailable', message: [401, 403].includes(record.status) ? 'refused at the grant: the token endpoint did not issue a token; no tool verdict was measured.' : 'Token grant could not issue a usable token; the comparison is incomplete.' };
          return;
        }
        const token = parsed.access_token;
        secrets.push(token);
        // The token exists only in this local scope, and is used for this sequence's immediate tool calls.
        headers.authorization = `Bearer ${token}`;
      } else if (!record.completed) {
        failed = { code: 'tool_failed', message: redact(`The ${tool === 'second' ? 'second' : 'first'} tool in sequence ${sequence} did not return a completed tool result: ${record.response.upstreamMessage || `HTTP ${record.status}`}`, secrets) };
      }
    } catch (error) {
      const reason = error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'upstream request timed out' : 'upstream connection failed';
      const detail = error?.code === 'ECONNREFUSED' ? 'connection refused' : reason;
      hops.push(exchange({ id, sequence, kind, tool, url, requestBody: kind === 'grant' ? null : JSON.parse(body), failure: detail, at }));
      failed = { code: detail === 'upstream request timed out' ? 'upstream_timeout' : 'upstream_unavailable', message: `Real upstream ${detail}; the comparison is incomplete.` };
    }
  };
  for (const sequence of ['A', 'B']) {
    await invoke(sequence, 'grant', 'token', tokenUrl, {
      'content-type': 'application/x-www-form-urlencoded', accept: 'application/json', authorization: `Basic ${secrets[1]}`,
    }, new URLSearchParams({ grant_type: 'client_credentials', scope: env.PF_SCOPE, audience: env.DOOR_URL, resource: env.DOOR_URL }).toString());
    const authorization = secrets.length > 2 ? `Bearer ${secrets.at(-1)}` : '';
    if (sequence === 'B') await invoke(sequence, 'tool', 'first', env.DOOR_URL, { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization }, JSON.stringify({ jsonrpc: '2.0', id: `${runId}-first`, method: 'tools/call', params: { name: env.SG_FIRST_TOOL, arguments: toolArguments(env.SG_FIRST_TOOL) } }));
    await invoke(sequence, 'tool', 'second', env.DOOR_URL, { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization }, JSON.stringify({ jsonrpc: '2.0', id: `${runId}-${sequence}`, method: 'tools/call', params: { name: env.SG_SECOND_TOOL, arguments: toolArguments(env.SG_SECOND_TOOL) } }));
  }
  const measured = comparison(hops);
  const error = failed || (!measured.complete ? { code: 'comparison_incomplete', message: 'The second tool was not reached in both sequences; the comparison is incomplete.' } : null);
  const result = { id: runId, source: 'real', real: true, mock: false, evaluator: 'per_call', complete: !error, error, measured, sequences: { A: hops.filter((hop) => hop.sequence === 'A'), B: hops.filter((hop) => hop.sequence === 'B') }, hops, calls: hops.filter((hop) => hop.kind === 'tool'), reply: error ? error.message : `Second tool verdict: A ${measured.a.verdict} (${measured.a.status}); B ${measured.b.verdict} (${measured.b.status}). ${measured.sameVerdict ? 'same verdict with and without the earlier call, observed in this run' : 'different verdicts, observed in this run'}.` };
  return result;
}
