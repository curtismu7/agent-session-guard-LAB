import { createRunObservability, LAYERS } from './runObservability.js';

// Only this lab's own stdout carries these events. There are no product-log readers or RUN_OBS_* settings.
const PRODUCT = 'agent-session-guard lab mock';
const REASONS = {
  person: 'This run has no person-approval event; the lab has no sign-in.',
  agent: 'This lab does not run an OBO token exchange in Real.',
  authorize: 'No PingOne Authorize call or log is part of this lab.',
  privilege: 'The policy evaluator is the lab mock, shown under Agent gateway; no Privilege response or log was received in Mock.',
  gateway: 'No mock gateway decision has been recorded for this run.',
  resource: 'No mock resource response has been recorded for this run.',
};
const text = (value) => String(value ?? '-').replace(/[^A-Za-z0-9._:/@-]/g, '_').slice(0, 80);
export function decisionLine({ at, runId, hopId = '-', layer = '-', kind = '-', outcome = 'info' }) {
  return `${at} agent-session-guard decision run=${text(runId)} hop=${text(hopId)} layer=${text(layer)} stage=${text(kind)} result=${text(outcome)}`;
}
const outcomeOf = (hop) => hop.verdict === 'allowed' ? 'allowed' : hop.verdict === 'refused' ? 'refused' : 'info';
function mockEvents(run, knownRules = []) {
  return run.hops.flatMap((hop) => {
    const person = [
      ...(hop.verdict === 'held' || hop.heldAt ? [{ at: hop.heldAt || hop.at, product: PRODUCT, outcome: 'info', message: 'A person’s approval is pending for this mock refund.', detail: { runId: run.id, hopId: hop.id }, layer: 'person', stage: 'approval' }] : []),
      ...(hop.resume ? [{ at: hop.resume.at, product: PRODUCT, outcome: hop.resume.allowed ? 'allowed' : 'refused', message: hop.resume.allowed ? 'A person approved resuming the held mock call.' : 'A person declined resuming the held mock call.', detail: { runId: run.id, hopId: hop.id }, layer: 'person', stage: 'approval' }] : []),
    ];
    const rule = hop.rule && knownRules.includes(hop.rule) ? hop.rule : '';
    const waiting = hop.verdict === 'held' || Boolean(hop.heldAt);
    const gate = { at: hop.at, product: PRODUCT, outcome: waiting ? 'info' : outcomeOf(hop), message: rule ? (waiting ? 'The lab session evaluator held this call for a person.' : `The lab evaluator ${hop.verdict === 'allowed' ? 'permitted' : 'refused'} ${hop.request.body.tool}.`) : 'The lab evaluator stopped this call because no rule decided it (default deny).', detail: { runId: run.id, hopId: hop.id, rule: rule || 'default deny', evaluator: hop.evaluator, reason: waiting ? 'held for person approval' : hop.reason } };
    const resource = waiting ? { at: hop.at, product: PRODUCT, outcome: 'info', message: 'The mock tool was not called while approval is pending.', detail: { runId: run.id, hopId: hop.id } } : { at: hop.at, product: PRODUCT, outcome: outcomeOf(hop), message: hop.verdict === 'allowed' ? 'The in-process mock returned a tool result.' : 'The in-process mock did not execute the refused tool.', detail: { runId: run.id, hopId: hop.id, verdict: hop.verdict } };
    const resumedGate = hop.resume ? { ...gate, at: hop.resume.at, outcome: 'allowed', message: `After person approval, the lab evaluator permitted ${hop.request.body.tool}.` } : null;
    const resumedResource = hop.resume ? { ...resource, at: hop.resume.at, outcome: 'allowed', message: 'After person approval, the in-process mock returned a tool result.', detail: { ...resource.detail, verdict: 'allowed' } } : null;
    return [
      ...person,
      { ...gate, layer: 'gateway', stage: 'gateway-check' },
      ...(resumedGate ? [{ ...resumedGate, layer: 'gateway', stage: 'gateway-resume' }] : []),
      { ...resource, layer: 'resource', stage: 'tool' },
      ...(resumedResource ? [{ ...resumedResource, layer: 'resource', stage: 'tool-resume' }] : []),
    ];
  });
}
export function mockLayers(run, knownRules = []) {
  if (!Array.isArray(run?.hops)) return [];
  const events = mockEvents(run, knownRules);
  return LAYERS.map((layer) => ({ layer, products: [], reason: REASONS[layer], simulated: events.filter((event) => event.layer === layer) }));
}
export function observeMock(run, knownRules = [], log = console.log) {
  const events = mockEvents(run, knownRules);
  // Approval appends only the new approval and resumed gateway/resource events.
  const fresh = run.hops.some((hop) => hop.resume)
    ? events.filter((event) => event.at === run.hops.find((hop) => hop.resume)?.resume.at)
    : events;
  for (const event of fresh) log(decisionLine({ ...event, runId: run.id, hopId: event.detail.hopId, kind: event.stage }));
}
export async function buildMockRecord(run, knownRules = []) {
  if (!run?.hops?.length) return null;
  const layers = mockLayers(run, knownRules);
  const times = layers.flatMap((layer) => layer.simulated.map((event) => Date.parse(event.at))).filter(Number.isFinite);
  const at = Math.min(...times); const until = Math.max(...times);
  const record = await createRunObservability().collectRun({ runId: run.id, startedAt: at, endedAt: Math.max(at, until), source: 'mock', layers });
  return { ...record, correlation: { runId: run.id } };
}

const realOutcome = (hop) => hop.verdict === 'allowed' || hop.verdict === 'granted' ? 'allowed' : hop.verdict === 'refused' ? 'refused' : 'info';
export function realLayers(run) {
  if (!Array.isArray(run?.hops)) return [];
  const grants = run.hops.filter((hop) => hop.kind === 'grant');
  const tools = run.hops.filter((hop) => hop.kind === 'tool');
  const rows = (list, message) => list.map((hop) => ({ at: hop.responseAt || hop.at, product: hop.kind === 'grant' ? 'token endpoint response' : 'door response', outcome: hop.completed === false ? 'info' : realOutcome(hop), message: message(hop), detail: { runId: run.id, hopId: hop.id, sequence: hop.sequence, status: hop.status ?? null, completed: hop.completed !== false } }));
  const privilege = tools.filter((hop) => hop.verdict === 'refused' && hop.completed !== false);
  return [
    { layer: 'person', reason: 'Real does not sign a person in or send an approval push.' },
    { layer: 'agent', reason: REASONS.agent },
    { layer: 'authorize', reason: REASONS.authorize },
    { layer: 'privilege', responses: rows(privilege, (hop) => `The door refused ${hop.tool}; this is the observed response, not a claim about which product component decided.`), reason: 'The door returned no explicit policy refusal in this run; the lab does not claim which product component authorized the allowed calls.' },
    { layer: 'gateway', responses: rows(grants, (hop) => hop.completed === false ? 'The token endpoint did not issue a usable token in this sequence.' : 'The token endpoint issued a token for this fresh sequence; its value is never shown.'), reason: 'No token endpoint response was received in this run.' },
    { layer: 'resource', responses: rows(tools, (hop) => hop.completed === false ? `The ${hop.tool} door call did not yield a completed tool verdict.` : `The door returned ${hop.verdict} for ${hop.tool}.`), reason: 'No door response was received in this run.' },
  ];
}
export async function buildRealRecord(run) {
  if (!run?.hops?.length) return null;
  const times = run.hops.flatMap((hop) => [Date.parse(hop.at), Date.parse(hop.responseAt || hop.at)]).filter(Number.isFinite);
  const at = Math.min(...times); const until = Math.max(...times);
  const record = await createRunObservability().collectRun({ runId: run.id, startedAt: at, endedAt: Math.max(at, until), source: 'real', layers: realLayers(run) });
  return { ...record, correlation: { runId: run.id } };
}
