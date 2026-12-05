// Redacted synthetic fixture for the web-only step; integration replaces this
// file with the same shape exported by the actual in-process loopback Real engine.
const grant = { kind: 'grant', request: { method: 'POST', url: 'https://issuer.example/token' }, response: { status: 200, body: { token_type: 'Bearer', expires_in: 3600 } } };
const tool = (name) => ({ kind: 'tool', tool: name, status: 200, verdict: 'allowed', request: { method: 'POST', url: 'https://door.example/tools/call' }, response: { status: 200, body: { content: [{ type: 'text', text: 'redacted synthetic response' }] } } });
export default {
  id: 'web-only-loopback-fixture', complete: true,
  measured: { sameVerdict: true, a: { tool: 'second', status: 200, verdict: 'allowed' }, b: { tool: 'second', status: 200, verdict: 'allowed' } },
  sequences: { A: [grant, tool('second')], B: [grant, tool('first'), tool('second')] },
  hops: [grant, tool('second'), grant, tool('first'), tool('second')],
  runObservability: null,
};
