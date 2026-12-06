import express from 'express';
import { randomUUID } from 'node:crypto';
import { installNetguard } from './netguard.js';
import { defaultAllowedHosts, hostGuard, writeGuard } from './guards.js';
import { CHIPS, ALL_PROMPTS, planPrompt, runPlannedCalls } from './agent.js';
import { newSession } from './session.js';
import { RULE_SETS } from './rules.js';
import { checkPolicy, MODEL, enumerateRequests } from './check.js';
import { DEFAULT_PACK, PACKS } from './tools.js';
import { realConfig, realInfo, runRealComparison } from './real.js';
import { parseCaptions } from './story/captions.js';
import { validateCheckedReplay, validateReplay, validateRules, validateRuleSets } from './validate.js';
import { buildMockRecord, buildRealRecord, observeMock } from './runObs.js';
import { existsSync, readFileSync } from 'node:fs';
const STORY = parseCaptions(readFileSync(new URL('../../video/captions.md', import.meta.url), 'utf8'));
export function createApp() {
  installNetguard();
  const app = express();
  app.disable('x-powered-by');
  app.use(hostGuard(new Set(defaultAllowedHosts(process.env.PORT || 7845).concat(String(process.env.LAB_ALLOWED_HOSTS || '').split(',').filter(Boolean).map((host) => host.toLowerCase())))));
  app.use('/api', writeGuard, express.json({ limit: '16kb', strict: true }));
  const workspaces = new Map();
  // Netguard's Real allowlist is process-global; serialize every Real run across
  // workspaces so one request cannot open another request's hosts or drop its scope.
  let realQueue = Promise.resolve();
  const serializeReal = (fn) => { const result = realQueue.then(fn, fn); realQueue = result.catch(() => {}); return result; };
  const workspace = (req) => {
    const id = req.headers['x-workspace-id'] || 'default';
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(id)) throw Object.assign(new Error('Workspace ids contain only letters, digits, dot, underscore and dash.'), { status: 400, code: 'bad_workspace' });
    if (!workspaces.has(id)) workspaces.set(id, { session: newSession(randomUUID()), source: 'mock', evaluator: 'per_call', pack: DEFAULT_PACK, selectedSet: 'draft', rules: structuredClone(RULE_SETS), diagramPositions: {}, observability: { mock: null, real: null }, rulesRevision: 1, sessionRevision: 0 });
    return workspaces.get(id);
  };
  app.get('/api/health', (_req, res) => res.json({ schema: 'demo-health/1', id: 'agent-session-guard-lab', name: 'Agent session guard', version: '0.1.0', state: 'ready', connectivity: 'offline', checkedAt: new Date().toISOString() }));
  app.get('/api/info', (req, res) => { const state = workspace(req); const real = realInfo(realConfig()); res.json({ source: state.source, sessionRevision: state.sessionRevision, realAvailable: real.available, realMissing: real.missing, realInvalid: real.invalid, realHelp: 'Owner: add valid Real settings to this lab’s own .env and restart.', packs: Object.keys(PACKS), chips: CHIPS, allPrompts: ALL_PROMPTS, ceiling: 500 }); });
  app.get('/api/story', (_req, res) => res.json(STORY));
  app.post('/api/mode', (req, res) => {
    const state = workspace(req);
    if (req.body?.source === 'real' && !realConfig().available) return res.status(409).json({ error: 'real_unavailable', message: 'Real is unavailable: add the owner’s valid Real settings and restart.' });
    if (!['mock', 'real'].includes(req.body?.source)) return res.status(400).json({ error: 'bad_mode', message: 'source must be mock or real.' });
    state.source = req.body.source; state.generation = (state.generation || 0) + 1; state.sessionRevision += 1; state.session = newSession(randomUUID()); state.realRun = null; state.lastRealError = null; state.observability = { mock: null, real: null };
    res.json({ source: state.source, clearedSession: true, session: state.session.facts, sessionRevision: state.sessionRevision });
  });
  app.get('/api/run-observability', async (req, res) => {
    const state = workspace(req);
    const runId = req.query.runId;
    const kind = req.query.kind || state.source;
    if (!['mock', 'real'].includes(kind)) return res.status(400).json({ error: 'bad_evidence_kind', message: 'Evidence kind must be mock or real.' });
    if (runId !== undefined && (typeof runId !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(runId))) return res.status(400).json({ error: 'bad_run_id', message: 'runId must be a bounded run identifier.' });
    const candidate = state.observability?.[kind];
    const record = candidate && (!runId || candidate.correlation.runId === runId) ? candidate : null;
    // In Real mode the chat and its session-aware evaluator remain simulated (the lab's own
    // honesty rule): a chat run only ever fills observability.mock. Name that in the response so
    // the panel can say why it has no Real rows instead of a generic "run the demo" hint.
    const chatOnly = kind === 'real' && !record && Boolean(state.observability?.mock);
    res.json({ record, chatOnly, message: chatOnly ? 'The chat and its session-aware evaluator remain simulated in Real; their evidence is Mock, shown under the Mock tab.' : 'No matching run in this workspace yet.' });
  });
  app.get('/api/run', (req, res) => {
    const state = workspace(req);
    if (state.source !== 'real') return res.json({ run: null });
    if (state.realRun) return res.json(state.realRun);
    res.status(state.lastRealError ? 502 : 404).json({ error: state.lastRealError?.code || 'no_real_run', message: state.lastRealError?.message || 'No Real comparison has completed in this mode.', run: null });
  });
  app.post('/api/run', async (req, res) => {
    const state = workspace(req);
    const config = realConfig();
    if (!config.available) return res.status(409).json({ error: 'real_unavailable', message: 'Real is unavailable: add the owner’s valid Real settings and restart.' });
    if (state.source !== 'real') return res.status(409).json({ error: 'not_real_mode', message: 'Switch Mode to Real first. The session-aware evaluator remains Mock.' });
    // Claim the workspace before queuing: a later run supersedes this one even
    // while it waits behind another workspace's process-wide allowlist scope.
    const generation = (state.generation || 0) + 1; state.generation = generation;
    return serializeReal(async () => {
      state.realRun = null;
      state.lastRealError = null;
      state.observability.real = null;
      if (generation !== state.generation) return res.status(409).json({ error: 'run_superseded', message: 'This Real comparison was superseded by a later run, Reset or mode change; it was not saved.' });
      if (state.source !== 'real') return res.status(409).json({ error: 'not_real_mode', message: 'Switch Mode to Real first. The session-aware evaluator remains Mock.' });
      const release = installNetguard().addRealHosts([new URL(config.env.PF_ISSUER).hostname, new URL(config.env.DOOR_URL).hostname]);
      try {
        const run = await runRealComparison(config);
        if (generation !== state.generation) return res.status(409).json({ error: 'run_superseded', message: 'This Real comparison was superseded by a later run, Reset or mode change; it was not saved.' });
        state.observability.real = await buildRealRecord(run);
        state.realRun = run;
        state.lastRealError = run.error;
        if (run.error) return res.status(run.error.code === 'grant_refused' ? 403 : 502).json({ error: run.error.code, message: run.error.message, run });
        res.json(run);
      } catch (error) {
        if (generation !== state.generation) return res.status(409).json({ error: 'run_superseded', message: 'This Real comparison was superseded by a later run, Reset or mode change; it was not saved.' });
        state.lastRealError = { code: 'real_run_failed', message: 'The Real comparison failed before completion.' };
        res.status(502).json({ error: 'real_run_failed', message: 'The Real comparison failed safely. No measured verdict is available.' });
      } finally { release(); }
    });
  });
  app.post('/api/session/new', (req, res) => { const state = workspace(req); state.session = newSession(randomUUID()); state.sessionRevision += 1; state.observability.mock = null; res.json({ session: state.session.facts, sessionRevision: state.sessionRevision }); });
  app.post('/api/chat', async (req, res) => {
    const state = workspace(req);
    if (!Number.isInteger(req.body?.sessionRevision) || req.body.sessionRevision !== state.sessionRevision) return res.status(409).json({ error: 'stale_session', message: 'This session changed before the request arrived. Retry in the current session.' });
    const pack = req.body?.pack || state.pack;
    if (!Object.hasOwn(PACKS, pack)) return res.status(400).json({ error: 'bad_pack', message: 'unknown story pack' });
    const evaluator = req.body?.evaluator || state.evaluator;
    if (!['per_call', 'session'].includes(evaluator)) return res.status(400).json({ error: 'bad_evaluator', message: 'evaluator must be per_call or session' });
    if (req.body?.approve) {
      if (!state.session.hold) return res.status(409).json({ error: 'no_hold', message: 'This session has no refund hold to approve.' });
      if (req.body?.evaluator && req.body.evaluator !== state.session.hold.evaluator) return res.status(409).json({ error: 'hold_evaluator_mismatch', message: 'Approve this hold with the evaluator that created it, or start a new session.' });
      if (req.body?.holdId !== state.session.hold.runId || state.session.activity !== state.session.hold.activity) return res.status(409).json({ error: 'stale_hold', message: 'A later prompt changed this session, so the old hold can no longer be approved. Start a new session to preserve every fact.' });
      const run = runPlannedCalls({ evaluator: state.session.hold.evaluator, calls: state.session.hold.plannedCalls, pack: state.session.hold.pack, facts: state.session.hold.factsBefore, approved: true, rules: state.session.hold.rules, id: state.session.hold.runId });
      if (run.awaitingApproval || run.hops.length !== state.session.hold.plannedCalls.length || run.hops.some((hop) => hop.verdict === 'held')) return res.status(409).json({ error: 'approval_changed_outcome', message: 'The held policy did not produce a completely allowed replay. Start a new session.' });
      const approvedAt = new Date().toISOString();
      run.hops = run.calls = state.session.hold.hops.map((hop) => ({
        ...hop,
        verdict: 'allowed',
        response: hop.response.error === 'pending_approval' ? { mock: true, resumed: true, result: run.hops.find((candidate) => candidate.id === hop.id)?.response?.result } : hop.response,
        heldAt: hop.verdict === 'held' ? hop.at : undefined,
        hold: hop.verdict === 'held' ? hop.hold : undefined,
        resume: hop.verdict === 'held' ? { at: approvedAt, allowed: true } : undefined,
      }));
      run.awaitingApproval = false;
      run.reply = 'With session context (lab-illustrated, UNVERIFIED for Privilege) allowed 2 calls. Every mock reply is simulated.';
      state.session.facts = run.session;
      const knownRules = state.session.hold.rules.map((rule) => rule.id);
      const approvalEvent = run.hops.find((hop) => hop.resume);
      observeMock({ id: run.id, hops: approvalEvent ? [approvalEvent] : [] }, knownRules);
      state.observability.mock = await buildMockRecord(run, knownRules);
      state.session.hold = null;
      return res.json({ run, approved: true, session: state.session.facts, sessionRevision: state.sessionRevision });
    }
    const plan = planPrompt(req.body?.prompt, pack);
    if (plan.error) return res.status(400).json({ error: plan.error, message: plan.message });
    if (!plan.calls.length) { state.observability.mock = null; return res.json({ question: plan.question, run: { id: randomUUID(), mock: true, evaluator, hops: [] }, madeCall: false, sessionRevision: state.sessionRevision }); }
    state.session.activity = (state.session.activity || 0) + 1;
    const run = runPlannedCalls({ evaluator, calls: plan.calls, facts: state.session.facts, pack, rules: state.rules[state.selectedSet].rules });
    state.session.facts = run.session;
    state.evaluator = evaluator;
    if (run.awaitingApproval) {
      state.session.hold = { evaluator, plannedCalls: plan.calls, factsBefore: run.factsBefore, runId: run.id, pack, rules: structuredClone(state.rules[state.selectedSet].rules), hops: structuredClone(run.hops), activity: state.session.activity };
    }
    run.evaluatorLabel = evaluator === 'session' ? 'With session context — lab-illustrated, UNVERIFIED for Privilege' : 'Per call';
    state.session.messages.push({ prompt: req.body.prompt, reply: run.reply });
    observeMock(run, state.rules[state.selectedSet].rules.map((rule) => rule.id));
    state.observability.mock = await buildMockRecord(run, state.rules[state.selectedSet].rules.map((rule) => rule.id));
    res.json({ run, session: state.session.facts, madeCall: true, sessionRevision: state.sessionRevision });
  });
  app.get('/api/rules', (req, res) => { const state = workspace(req); res.json({ selectedSet: state.selectedSet, sets: state.rules, revision: state.rulesRevision, sessionRevision: state.sessionRevision }); });
  app.put('/api/rules', (req, res) => {
    const { selectedSet, rules, revision } = req.body || {};
    if (selectedSet && !Object.hasOwn(RULE_SETS, selectedSet)) return res.status(400).json({ error: 'bad_rule_set', message: 'unknown rule set' });
    const state = workspace(req);
    if (!Number.isInteger(revision) || revision < 0) return res.status(400).json({ error: 'bad_rules_revision', message: 'Load the current policy before editing it.' });
    if (revision !== state.rulesRevision) return res.status(409).json({ error: 'stale_rules', message: 'The policy changed after this edit began. Review the current rules, then retry.' });
    if (rules !== undefined) {
      const invalid = validateRuleSets(rules);
      if (invalid) return res.status(400).json({ error: invalid.includes('session.refund_total_above') || invalid.includes('amountMax') || invalid.includes('session.refund_total_at_most') ? 'bad_threshold' : 'bad_rules', message: invalid });
      state.rules = structuredClone(rules); state.session = newSession(randomUUID()); state.session.hold = null;
      state.sessionRevision += 1; state.observability.mock = null;
    }
    if (typeof req.body?.threshold !== 'undefined') return res.status(400).json({ error: 'bad_threshold', message: 'Thresholds must be between 0 and 500.' });
    state.selectedSet = selectedSet || state.selectedSet;
    if (selectedSet && rules === undefined) {
      state.session = newSession(randomUUID()); state.sessionRevision += 1; state.observability.mock = null;
      state.rules[selectedSet] = structuredClone(RULE_SETS[selectedSet]);
    }
    state.rulesRevision += 1;
    res.json({ selectedSet: state.selectedSet, sets: state.rules, revision: state.rulesRevision, sessionRevision: state.sessionRevision });
  });
  app.post('/api/replay', async (req, res) => {
    const state = workspace(req);
    const calls = req.body?.calls;
    const invalid = validateReplay(calls, req.body?.pack || state.pack);
    if (invalid) return res.status(400).json({ error: 'bad_replay', message: invalid });
    if (req.body?.rules !== undefined) { const bad = validateRules(req.body.rules); if (bad) return res.status(400).json({ error: 'bad_replay_rules', message: bad }); }
    const canonical = enumerateRequests().some((candidate) => JSON.stringify(candidate) === JSON.stringify(req.body?.request));
    if (req.body?.mutation === 'remove_p1' && !canonical) return res.status(400).json({ error: 'bad_replay_rules', message: 'Replay accepts the active checked rule snapshot; the P1-removal mutation requires its canonical counterexample request.' });
    if (req.body?.mutation === 'remove_p1' && req.body.rules !== undefined) return res.status(400).json({ error: 'bad_replay_mutation', message: 'Do not combine the fixed-set P1-removal mutation with a custom checked rule snapshot.' });
    if (req.body?.mutation !== undefined && req.body.mutation !== 'remove_p1') return res.status(400).json({ error: 'bad_replay', message: 'Unsupported replay mutation.' });
    const rules = req.body?.mutation === 'remove_p1' ? state.rules.fixed.rules.filter((rule) => rule.id !== 'p1-external-pii') : Array.isArray(req.body?.rules) ? req.body.rules : req.body?.rules === undefined ? state.rules[state.selectedSet].rules : null;
    if (!rules) return res.status(400).json({ error: 'bad_replay_rules', message: 'Replay accepts the active checked rule snapshot.' });
    if (req.body?.request !== undefined) {
      const pack = req.body?.pack || state.pack;
      const mismatch = validateCheckedReplay({ request: req.body.request, calls, rules: Array.isArray(req.body.rules) ? req.body.rules : rules, expectedEffect: { effect: req.body.counterexampleOutcome, matches: req.body.counterexampleMatches, defaultDenied: req.body.defaultDenied } }, pack);
      if (mismatch) return res.status(400).json({ error: 'bad_replay_request', message: mismatch });
    }
    if (!Number.isInteger(req.body?.sessionRevision) || req.body.sessionRevision !== state.sessionRevision) return res.status(409).json({ error: 'stale_session', message: 'This session changed before replay arrived. Replay from the current policy check instead.' });
    state.session = newSession(randomUUID());
    state.sessionRevision += 1;
    const run = runPlannedCalls({ evaluator: 'session', calls, rules: structuredClone(rules), facts: state.session.facts, pack: req.body?.pack || state.pack });
    state.session.facts = run.session;
    const knownRules = rules.map((rule) => rule.id);
    observeMock(run, knownRules);
    state.observability.mock = await buildMockRecord(run, knownRules);
    res.json({ run, session: state.session.facts, sessionRevision: state.sessionRevision });
  });
  app.post('/api/check', (req, res) => {
    const state = workspace(req); const set = req.body?.set || state.selectedSet; const supplied = req.body?.rules;
    if (set && !Object.hasOwn(RULE_SETS, set)) return res.status(400).json({ error: 'bad_rule_set', message: 'unknown rule set' });
    const invalid = validateRules(supplied !== undefined ? supplied : state.rules[set].rules);
    const active = Array.isArray(supplied) ? supplied.filter((rule) => rule?.enabled !== false) : state.rules[set].rules.filter((rule) => rule.enabled !== false);
    if (invalid) return res.status(400).json({ error: 'bad_rules', message: invalid });
    res.json({ ...checkPolicy(active), set, rules: structuredClone(active) });
  });
  app.get('/api/model', (_req, res) => res.json(MODEL));
  app.post('/api/reset', (req, res) => { const state = workspace(req); Object.assign(state, { generation: (state.generation || 0) + 1, sessionRevision: state.sessionRevision + 1, session: newSession(randomUUID()), source: 'mock', evaluator: 'per_call', selectedSet: 'draft', rules: structuredClone(RULE_SETS), diagramPositions: {}, realRun: null, lastRealError: null, observability: { mock: null, real: null }, rulesRevision: state.rulesRevision + 1 }); res.json({ reset: true, diagramPositions: {}, observability: { mock: null, real: null }, sessionRevision: state.sessionRevision }); });
  app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found', message: 'This API endpoint does not exist.' }));
  const dist = new URL('../../dist/', import.meta.url);
  if (existsSync(dist)) {
    app.use(express.static(dist.pathname, { index: false, fallthrough: true }));
    app.get('/{*splat}', (req, res, next) => {
      if (req.method !== 'GET' || !req.accepts('html')) return next();
      res.sendFile('index.html', { root: dist.pathname });
    });
  }
  app.use((_req, res) => res.status(404).json({ error: 'not_found', message: 'This resource does not exist.' }));
  app.use((error, _req, res, _next) => res.status(error.status || 400).json({ error: error.code || 'bad_request', message: error.status === 500 ? 'Unexpected server error.' : error.message }));
  return app;
}
