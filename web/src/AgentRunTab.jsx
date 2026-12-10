import { useEffect, useRef, useState } from 'react';
import AgentColumn from './agent-run/AgentColumn.jsx';
import AgentRunLayout from './agent-run/AgentRunLayout.jsx';
import EvidenceColumn from './agent-run/EvidenceColumn.jsx';
import Beat from './agent-run/Beat.jsx';
import useRevealedHops from './agent-run/useRevealedHops.js';
import { nowOf } from './agent-run/nowLine.js';
import Json from './components/JsonPane.jsx';
import GatewayTrace from './gateway-trace/GatewayTrace.jsx';
import RunObservabilityPanel from './RunObservabilityPanel.jsx';
import './gateway-trace/gateway-trace.css';
import { get, post } from './api.js';
import graph from './diagram-data.js';
import { CAST, evidenceHops, outcomeOf } from './evidenceHops.js';
import { AIRLINE } from '../../server/src/brand/airlineBrand.js';

const EVALUATORS = [['per_call', 'Per call'], ['session', 'With session context']];
// The server's run.hops are call records (one per tool call, verdicts allowed|refused|held). The evidence column draws the standard
// cast from them (evidenceHops.js: browser, agent, gateway, policy, MCP tool); this tab's own verdicts, traces and header status
// still read the call records, kept as run.calls.
const ingest = (run, prompt, route, body) => ({ ...run, prompt, route, body, calls: run.hops || [], hops: evidenceHops(run, { prompt, route, body }) });
// The banner follows the reveal: no verdict until the hop that settles it is drawn.
function decision(calls, shown) {
  const outcome = outcomeOf(calls);
  const settled = shown.some((hop) => ['tool-refused', 'agent-reply'].includes(hop.kind) || hop.verdict === 'held');
  if (!outcome || !settled) return null;
  return { outcome, text: calls.at(-1).reason };
}
// Stable consumer boundary for the parent/child session-revision contract test.
export const AgentRunTabProbe = { rendered: (props) => <AgentRunTab {...props} /> };

export default function AgentRunTab({ pack = 'airlines', evaluator = 'per_call', onEvaluator, prompts = [], resetKey = 0, onRun, replay, onReplayDone, sessionRevision = 0, onSessionRevision, source = 'mock' }) {
  const [turns, setTurns] = useState([]);
  const [session, setSession] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(null);
  const [approval, setApproval] = useState(null);
  const history = useRef([]);
  const cleared = useRef(resetKey);
  const evaluatorRef = useRef(evaluator);
  const sessionGeneration = useRef(0);
  // Invalidate during render on Reset, so a pending callback cannot publish
  // before the reset effect runs. Unmount invalidates any other navigation.
  const renderedReset = useRef(resetKey);
  if (renderedReset.current !== resetKey) { renderedReset.current = resetKey; sessionGeneration.current += 1; }
  useEffect(() => () => { sessionGeneration.current += 1; }, []);
  const revision = useRef(sessionRevision);
  const [observabilityRevision, setObservabilityRevision] = useState(0);
  const updateRevision = (response, generation = sessionGeneration.current) => {
    if (generation !== sessionGeneration.current) return;
    if (!response.ok) return;
    if (Number.isInteger(response.data?.sessionRevision)) revision.current = response.data.sessionRevision;
    onSessionRevision?.(revision.current);
  };
  useEffect(() => { revision.current = sessionRevision; }, [sessionRevision]);
  const run = turns.at(-1)?.run || { id: '', hops: [], calls: [] };
  const hops = run.hops;
  const calls = run.calls || [];
  const live = useRevealedHops({ hops, runKey: run.id, resetKey });
  useEffect(() => {
    if (cleared.current === resetKey) return;
    cleared.current = resetKey; setTurns([]); setSession(null); setApproval(null); setSelected(null); setBusy(false); setError(null); setPanelRunId(''); onRun?.([]); history.current = [];
  }, [resetKey]);
  useEffect(() => {
    evaluatorRef.current = evaluator;
    if (!replay) newSession();
  }, [evaluator]);
  useEffect(() => { if (live.done || live.held) onRun?.(hops); }, [live.done, live.held, hops, onRun]);
  useEffect(() => { if (!live.done && !live.held) return; const element = document.querySelector('[data-testid="evidence-count"]'); if (element) element.dataset.complete = 'true'; return () => { if (element) delete element.dataset.complete; }; }, [live.done, live.held, run.id]);
  const [panelRunId, setPanelRunId] = useState('');
  useEffect(() => { if ((live.done || live.held) && !busy) setPanelRunId(run.id); }, [live.done, live.held, run.id, busy]);
  useEffect(() => {
    if (!replay) return;
    (async () => {
      sessionGeneration.current += 1;
      const generation = sessionGeneration.current;
      setTurns([]); setSession(null); setApproval(null); setSelected(null); setBusy(true); setError(null); history.current = [];
      window.dispatchEvent(new Event('asg:run-start'));
      const r = await post('/api/replay', {
        calls: replay.calls, request: replay.request, set: replay.set, rules: replay.rules,
        pack: replay.pack || pack, sessionRevision: revision.current,
        ...(replay.counterexampleOutcome ? { counterexampleOutcome: replay.counterexampleOutcome, counterexampleMatches: replay.counterexampleMatches, defaultDenied: replay.defaultDenied } : {}),
        ...(replay.mutation ? { mutation: replay.mutation } : {}),
      });
      updateRevision(r, generation);
      if (generation !== sessionGeneration.current) { window.dispatchEvent(new CustomEvent('asg:run-end', { detail: { ok: false } })); return; }
      if (!r.ok) { setError(r.data.message); setBusy(false); window.dispatchEvent(new CustomEvent('asg:run-end', { detail: { ok: false } })); onReplayDone?.(); return; }
      const prompt = `Replay the ${replay.property || 'policy'} counterexample`;
      const next = ingest(r.data.run, prompt, '/api/replay', { property: replay.property });
      setSession(r.data.session);
      setTurns([{ id: next.id, you: prompt, text: next.reply, run: next, steps: next.hops, outcome: outcomeOf(next.calls) }]);
      setBusy(false);
      window.dispatchEvent(new CustomEvent('asg:run-end', { detail: { ok: true } }));
      onReplayDone?.();
    })();
  }, [replay, onReplayDone, pack]);
  const send = async (prompt) => {
    if (busy || !String(prompt).trim()) return;
    setBusy(true); setError(null); setSelected(null); setPanelRunId('');
    const generation = sessionGeneration.current;
    const id = crypto.randomUUID(); history.current.push(prompt);
    setTurns((old) => [...old, { id, you: prompt, working: true, steps: [] }]);
    window.dispatchEvent(new Event('asg:run-start'));
    const result = await post('/api/chat', { prompt, pack, evaluator, sessionRevision: revision.current });
    updateRevision(result, generation);
    if (generation === sessionGeneration.current) {
      if (!result.ok) setTurns((old) => old.map((turn) => turn.id === id ? { ...turn, working: false, text: result.data.message, outcome: 'ERROR', run: { id, hops: [] } } : turn));
      else {
        const next = ingest(result.data.run, prompt, '/api/chat', { pack, evaluator });
        setSession(result.data.session); setTurns((old) => old.map((turn) => turn.id === id ? { ...turn, working: false, text: result.data.run.reply || result.data.question, run: next, steps: next.hops, outcome: outcomeOf(next.calls) } : turn));
        if (result.data.run.awaitingApproval) setApproval(id);
      }
      setBusy(false);
    }
    if (generation === sessionGeneration.current) window.dispatchEvent(new CustomEvent('asg:run-end', { detail: { ok: result.ok } }));
  };
  const approve = async () => {
    const generation = sessionGeneration.current;
    const result = await post('/api/chat', { approve: true, evaluator: evaluatorRef.current, holdId: run.id, sessionRevision: revision.current });
    updateRevision(result, generation);
    if (generation !== sessionGeneration.current) return false;
    if (!result.ok) throw new Error(result.data.message);
    const next = ingest(result.data.run, run.prompt, run.route, run.body);
    setSession(result.data.session);
    setTurns((old) => old.map((turn) => turn.id === approval ? { ...turn, text: result.data.run.reply, run: next, steps: next.hops, outcome: 'PERMIT' } : turn));
    setApproval(null);
    setPanelRunId('');
    setObservabilityRevision((n) => n + 1);
    setPanelRunId(next.id);
    return true;
  };
  const newSession = async () => {
    sessionGeneration.current += 1;
    setTurns([]); setSession(null); setApproval(null); setSelected(null); setBusy(false); setError(null); setPanelRunId(''); onRun?.([]); history.current = [];
    const generation = sessionGeneration.current;
    const result = await post('/api/session/new');
    updateRevision(result, generation);
    if (generation !== sessionGeneration.current) return false;
    if (!result.ok) { setError(result.data.message); return false; }
    setSession(result.data.session);
    return true;
  };
  const approveAndClose = async () => { const ok = await approve(); if (ok) document.querySelector('[data-testid="composer-input"]')?.focus(); };
  const awaitingApproval = Boolean(approval && live.held);
  const assistant = ({ airlines: [`${AIRLINE.shortName} travel assistant`, 'Ask the travel assistant…'], finance: ['Example Bank account assistant', 'Ask the account assistant…'], health: ['Example Health care assistant', 'Ask the care assistant…'], retail: ['Example Retail order assistant', 'Ask the order assistant…'] })[pack] || ['Session guard assistant', 'Ask the assistant…'];
  const shownRun = turns.at(-1);
  const asked = new Map(live.shown.filter((hop) => hop.kind === 'gateway-check').map((hop) => [hop.call, hop.n]));
  const traces = calls.filter((call) => asked.has(call.id)).map((call) => { const n = asked.get(call.id); const status = call.verdict === 'allowed' ? 200 : call.verdict === 'held' ? 428 : 403; return { step: n, title: call.title, status, trace: { source: 'mock', request: call.request, response: { status, body: call.response }, decisions: [{ id: call.rule || `step-${n}`, label: call.rule || 'default deny', outcome: call.verdict === 'allowed' ? 'pass' : call.verdict === 'held' ? 'info' : 'fail', basis: 'checked', evidence: call.reason }] } }; });
  const evidence = <EvidenceColumn hops={hops} shown={live.shown} selected={selected} onSelect={setSelected} onCloseDetail={() => setSelected(null)} decision={decision(calls, live.shown)} started={hops.length > 0} runKey={run.id} working={live.playing} onReplay={live.replay} onSkip={live.skip} saveTurns={shownRun ? [shownRun] : []} graph={graph} JsonView={Json} views={['sequence', 'reel', 'topology']} starterCast={CAST} hint="Select a call to inspect its exact mock request, response and rule."><details className="run-details"><summary>What the lab gateway did (simulated)</summary>{traces.length ? <GatewayTrace exchanges={traces} source="mock" basisNote="Every response here is simulated by this lab's in-process mock MCP server; no tenant or product log was read." /> : <p>No call yet.</p>}</details></EvidenceColumn>;
  // ui-pattern: allow P9 the pinned AgentColumn supplies Send as this view's one primary, which the static checker cannot expand
  return <><section className="agent-tab" aria-label="Agent chat"><h2 className="sr-only">Agent chat and authorization evidence</h2>
    <div className="agent-controls"><div className="seg" role="group" aria-label="Authorization evaluator">{EVALUATORS.map(([id, label]) => <button type="button" key={id} aria-pressed={evaluator === id} onClick={() => onEvaluator?.(id)}>{label}</button>)}</div><button type="button" onClick={newSession}>New session</button></div>
    {evaluator === 'session' && <p className="context-note">Lab-illustrated, <strong>UNVERIFIED for Privilege</strong>. Facts come only from earlier allowed calls in this chat.</p>}
    {session && <dl className="session-facts" aria-label="Session facts"><div><dt>PII read</dt><dd data-testid="session-pii-read">{String(session.pii_read)}</dd></div><div><dt>Identity verified</dt><dd data-testid="session-identity-verified">{String(session.identity_verified)}</dd></div><div><dt>Refund total</dt><dd data-testid="session-refund-total">${session.refund_total}</dd></div><div><dt>External sends</dt><dd data-testid="session-external-sends">{session.external_sends}</dd></div></dl>}
    {error && <div role="alert" className="notice" data-tone="error"><p className="notice__body">{error}</p></div>}
    <AgentRunLayout agent={<AgentColumn agent={{ initials: 'AG', name: assistant[0], actingFor: 'you' }} status={awaitingApproval ? 'held' : busy ? 'running' : outcomeOf(calls) === 'DENY' ? 'refused' : turns.length ? 'done' : 'ready'} now={nowOf(live)} starter={{ title: 'What would you like to do?', blurb: 'Ask about an itinerary, profile, refund or email. This is a scripted agent, not an LLM; every mock response is simulated.' }} turns={turns.map((turn) => ({ ...turn, steps: turn.id === shownRun?.id ? live.shown : turn.steps }))} scrollKey={turns.length} beat={awaitingApproval && <Beat title="Approve this refund" phase="pending" steps={['Request', 'Policy', 'Person', 'Resume']} currentStep={2} onApprove={approveAndClose}><p>The allowed refund total would pass $500. Approval replays the original two calls under the held policy: the first keeps its steps, and the held second call becomes allowed.</p></Beat>} chips={{ label: 'Try one', items: prompts.map((text, index) => ({ id: `prompt-${index}`, text, onPick: () => send(text) })) }} picker={{ label: 'All prompts', groups: [{ label: 'Story prompts', items: prompts.map((text, index) => ({ id: `all-${index}`, text, onPick: () => send(text) })) }] }} composer={{ kind: 'chat', onSubmit: send, running: busy, maxLength: 1024, history: history.current, placeholder: assistant[1] }} />} evidence={evidence} />
  </section><RunObservabilityPanel runId={panelRunId} source={source === 'real' ? 'real' : 'mock'} resetKey={`${resetKey}-${observabilityRevision}`} /></>;
}
