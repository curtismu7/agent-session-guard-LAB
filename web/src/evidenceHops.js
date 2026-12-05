// evidenceHops: turn the server's call records (one per tool call, run.hops) into the standard demo-hop/1 cast the shared evidence
// column draws (AGENT-RUN-ADOPTION-GUIDE section 6; same shape as cedar-in-privilege-LAB's hopsOf). Nothing is invented: titles name
// the call, every fact is the engine's own reason, and the requests and responses are the records the server sent.
//
// Order: the prompt (browser to agent); per call: the agent asks the gateway, the gateway asks the policy, then either the tool runs
// (gateway to MCP tool) or the gateway refuses (gateway to agent); the reply (agent to browser). A held call ends the drawn run at its
// policy step until it is approved; once approved, that step reads "needs approval" (obligation) and the reveal carries on.
// The tool a refusal never reached is listed last as a `skip` hop (ran: false for the Story proof counter).

export const CAST = ['browser', 'agent', 'gateway', 'authorize', 'mcp'];
const JSON_HEADERS = { 'content-type': 'application/json' };
const NO_RESPONSE = { status: null, headers: {}, body: null };
const STATUS = { allowed: 200, held: 428, refused: 403 };

export function evidenceHops(run, { prompt, route = '/api/chat', body = {} } = {}) {
  const calls = Array.isArray(run?.hops) ? run.hops : [];
  if (!calls.length) return [];
  const out = [];
  const skipped = [];
  const add = (hop) => { const n = out.length + 1; out.push({ schema: 'demo-hop/1', mock: true, ...hop, n, id: `${run.id}-h${n}` }); return n; };

  const promptN = add({
    kind: 'prompt', from: 'browser', to: 'agent', verdict: 'ok', title: 'Send the prompt',
    fact: 'The visitor’s words go to the scripted agent. It only picks tools; it cannot change a rule or a verdict.',
    request: { method: 'POST', url: route, headers: JSON_HEADERS, body: { prompt, ...body } }, response: NO_RESPONSE,
  });

  let held = false;
  for (const call of calls) {
    const approved = Boolean(call.resume);
    const verdict = approved ? 'allowed' : call.verdict;
    const status = STATUS[call.verdict] ?? null;
    const asked = add({
      kind: 'gateway-check', from: 'agent', to: 'gateway', verdict: 'ok', title: call.title, call: call.id,
      fact: `The agent asks for ${call.request?.body?.tool}; the gateway checks it before any tool sees it.`,
      request: { headers: JSON_HEADERS, ...call.request }, response: NO_RESPONSE, traceparent: call.traceparent,
    });
    const policyVerdict = approved ? 'obligation' : verdict === 'allowed' ? 'ok' : verdict === 'held' ? 'held' : 'deny';
    add({
      kind: 'policy-check', from: 'gateway', to: 'authorize', verdict: policyVerdict, call: call.id,
      title: call.evaluator === 'session' ? 'Check the rules with session facts' : 'Check the rules for this call',
      fact: `${call.rule ? `Rule ${call.rule}: ` : ''}${call.reason}${approved ? ' A person approved it.' : ''}`,
      note: 'in-process evaluation by the lab’s mock gateway, not an HTTP call',
      request: {}, response: {}, rule: call.rule,
    });
    if (verdict === 'held') { held = true; break; }
    if (verdict === 'allowed') {
      add({
        kind: 'tool-dispatched', from: 'gateway', to: 'mcp', verdict: 'ok', title: 'Run the tool', call: call.id,
        fact: 'The mock MCP tool runs and answers. Its reply is simulated.',
        request: { headers: JSON_HEADERS, ...call.request }, response: { status: 200, headers: JSON_HEADERS, body: call.response }, traceparent: call.traceparent,
      });
    } else {
      add({
        kind: 'tool-refused', from: 'gateway', to: 'agent', verdict: 'deny', title: 'Refuse the call', call: call.id, answers: asked,
        fact: call.reason, request: {}, response: { status, headers: JSON_HEADERS, body: call.response },
      });
      skipped.push({ kind: 'tool-dispatched', from: 'gateway', to: 'mcp', verdict: 'skip', ran: false, title: 'Run the tool', call: call.id, note: 'not reached: the gateway refused the call', request: {}, response: {} });
    }
  }
  if (!held && run.reply) {
    add({ kind: 'agent-reply', from: 'agent', to: 'browser', verdict: 'ok', title: 'Answer in the chat', answers: promptN, fact: run.reply, request: {}, response: { status: 200, headers: JSON_HEADERS, body: { reply: run.reply } } });
  }
  for (const hop of skipped) add(hop);
  return out;
}

// The verdict of the run, read from the server's call records (run.hops as the server sent them; never from the reply hop).
export function outcomeOf(calls) {
  const last = (calls || []).at(-1);
  if (!last) return null;
  if (last.resume || last.verdict === 'allowed') return 'PERMIT';
  return last.verdict === 'held' ? 'HOLD' : 'DENY';
}
