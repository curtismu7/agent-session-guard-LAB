import express from 'express';
import { randomUUID } from 'node:crypto';
import { installNetguard } from './netguard.js';
import { defaultAllowedHosts, hostGuard, writeGuard } from './guards.js';
import { CHIPS, ALL_PROMPTS, planPrompt, runPlannedCalls } from './agent.js';
import { newSession } from './session.js';
import { RULE_SETS } from './rules.js';
import { checkPolicy, MODEL, enumerateRequests } from './check.js';
import { DEFAULT_PACK, PACKS } from './tools.js';
import { parseCaptions } from './story/captions.js';
import { validateReplay, validateRules, validateRuleSets } from './validate.js';
import { readFileSync } from 'node:fs';
const STORY = parseCaptions(readFileSync(new URL('../../video/captions.md', import.meta.url), 'utf8'));
export function createApp() {
  installNetguard();
  const app = express();
  app.disable('x-powered-by');
  app.use(hostGuard(new Set(defaultAllowedHosts(process.env.PORT || 7845).concat(String(process.env.LAB_ALLOWED_HOSTS || '').split(',').filter(Boolean).map((host) => host.toLowerCase())))));
  app.use('/api', writeGuard, express.json({ limit: '16kb', strict: true }));
  const workspaces = new Map();
  const workspace = (req) => {
    const id = req.headers['x-workspace-id'] || 'default';
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(id)) throw Object.assign(new Error('Workspace ids contain only letters, digits, dot, underscore and dash.'), { status: 400, code: 'bad_workspace' });
    if (!workspaces.has(id)) workspaces.set(id, { session: newSession(randomUUID()), source: 'mock', evaluator: 'per_call', pack: DEFAULT_PACK, selectedSet: 'draft', rules: structuredClone(RULE_SETS), diagramPositions: {} });
    return workspaces.get(id);
  };
  app.get('/api/health', (_req, res) => res.json({ schema: 'demo-health/1', id: 'agent-session-guard-lab', name: 'Agent session guard', version: '0.1.0', state: 'ready', connectivity: 'offline', checkedAt: new Date().toISOString() }));
  app.get('/api/info', (req, res) => { const state = workspace(req); res.json({ source: state.source, realAvailable: false, realMissing: ['PF_ISSUER', 'PF_CLIENT_ID', 'PF_CLIENT_SECRET', 'PF_SCOPE', 'DOOR_URL'], realHelp: 'Owner: add valid Real settings to this lab’s own .env and restart.', packs: Object.keys(PACKS), chips: CHIPS, allPrompts: ALL_PROMPTS, ceiling: 500 }); });
  app.get('/api/story', (_req, res) => res.json(STORY));
  app.post('/api/mode', (req, res) => {
    const state = workspace(req);
    if (req.body?.source === 'real') return res.status(409).json({ error: 'real_unavailable', message: 'Real is unavailable: add the owner’s valid Real settings and restart.' });
    if (req.body?.source !== 'mock') return res.status(400).json({ error: 'bad_mode', message: 'source must be mock or real.' });
    state.source = 'mock'; state.session = newSession(randomUUID());
    res.json({ source: state.source, clearedSession: true, session: state.session.facts });
  });
  app.post('/api/session/new', (req, res) => { const state = workspace(req); state.session = newSession(randomUUID()); res.json({ session: state.session.facts }); });
  app.post('/api/chat', (req, res) => {
    const state = workspace(req);
    const pack = req.body?.pack || state.pack;
    if (!Object.hasOwn(PACKS, pack)) return res.status(400).json({ error: 'bad_pack', message: 'unknown story pack' });
    const evaluator = req.body?.evaluator || state.evaluator;
    if (!['per_call', 'session'].includes(evaluator)) return res.status(400).json({ error: 'bad_evaluator', message: 'evaluator must be per_call or session' });
    if (req.body?.approve) {
      if (!state.session.hold) return res.status(409).json({ error: 'no_hold', message: 'This session has no refund hold to approve.' });
      if (req.body?.evaluator && req.body.evaluator !== state.session.hold.evaluator) return res.status(409).json({ error: 'hold_evaluator_mismatch', message: 'Approve this hold with the evaluator that created it, or start a new session.' });
      const run = runPlannedCalls({ ...state.session.hold, facts: state.session.facts, approved: true, rules: state.rules[state.selectedSet].rules });
      state.session.facts = run.session; state.session.hold = null;
      return res.json({ run, approved: true, session: state.session.facts });
    }
    const plan = planPrompt(req.body?.prompt, pack);
    if (plan.error) return res.status(400).json({ error: plan.error, message: plan.message });
    if (!plan.calls.length) return res.json({ question: plan.question, run: { id: randomUUID(), mock: true, evaluator, hops: [] }, madeCall: false });
    const run = runPlannedCalls({ evaluator, calls: plan.calls, facts: state.session.facts, pack, rules: state.rules[state.selectedSet].rules });
    state.session.facts = run.session;
    state.evaluator = evaluator;
    if (run.awaitingApproval) {
      const heldIndex = run.calls.findIndex((hop) => hop.verdict === 'held');
      state.session.hold = { evaluator, calls: [plan.calls[heldIndex]], pack };
    }
    run.evaluatorLabel = evaluator === 'session' ? 'With session context — lab-illustrated, UNVERIFIED for Privilege' : 'Per call';
    state.session.messages.push({ prompt: req.body.prompt, reply: run.reply });
    res.json({ run, session: state.session.facts, madeCall: true });
  });
  app.get('/api/rules', (req, res) => { const state = workspace(req); res.json({ selectedSet: state.selectedSet, sets: state.rules }); });
  app.put('/api/rules', (req, res) => {
    const { selectedSet, rules } = req.body || {};
    if (selectedSet && !Object.hasOwn(RULE_SETS, selectedSet)) return res.status(400).json({ error: 'bad_rule_set', message: 'unknown rule set' });
    const state = workspace(req);
    if (rules !== undefined) {
      const invalid = validateRuleSets(rules);
      if (invalid) return res.status(400).json({ error: invalid.includes('session.refund_total_above') || invalid.includes('amountMax') || invalid.includes('session.refund_total_at_most') ? 'bad_threshold' : 'bad_rules', message: invalid });
      state.rules = structuredClone(rules); state.session = newSession(randomUUID()); state.session.hold = null;
    }
    if (typeof req.body?.threshold !== 'undefined') return res.status(400).json({ error: 'bad_threshold', message: 'Thresholds must be between 0 and 500.' });
    state.selectedSet = selectedSet || state.selectedSet;
    if (selectedSet && rules === undefined) { state.session = newSession(randomUUID()); state.rules[selectedSet] = structuredClone(RULE_SETS[selectedSet]); }
    res.json({ selectedSet: state.selectedSet, sets: state.rules });
  });
  app.post('/api/replay', (req, res) => {
    const state = workspace(req);
    const calls = req.body?.calls;
    const invalid = validateReplay(calls, req.body?.pack || state.pack);
    if (invalid) return res.status(400).json({ error: 'bad_replay', message: invalid });
    state.session = newSession(randomUUID());
    const canonical = enumerateRequests().some((candidate) => JSON.stringify(candidate) === JSON.stringify(req.body?.request));
    const rules = req.body?.mutation === 'remove_p1' && canonical ? state.rules.fixed.rules.filter((rule) => rule.id !== 'p1-external-pii') : req.body?.rules === undefined ? state.rules[state.selectedSet].rules : null;
    if (!rules) return res.status(400).json({ error: 'bad_replay_rules', message: 'Replay accepts the current set; the P1-removal mutation requires its canonical counterexample request.' });
    const run = runPlannedCalls({ evaluator: 'session', calls, rules, facts: state.session.facts, pack: req.body?.pack || state.pack });
    state.session.facts = run.session;
    res.json({ run, session: state.session.facts });
  });
  app.post('/api/check', (req, res) => {
    const state = workspace(req); const set = req.body?.set || state.selectedSet; const supplied = req.body?.rules;
    if (set && !Object.hasOwn(RULE_SETS, set)) return res.status(400).json({ error: 'bad_rule_set', message: 'unknown rule set' });
    if (supplied !== undefined) {
      const invalid = validateRules(supplied);
      if (invalid) return res.status(400).json({ error: 'bad_rules', message: invalid });
    }
    res.json(checkPolicy(Array.isArray(supplied) ? supplied : state.rules[set].rules));
  });
  app.get('/api/model', (_req, res) => res.json(MODEL));
  app.post('/api/reset', (req, res) => { const state = workspace(req); Object.assign(state, { session: newSession(randomUUID()), source: 'mock', evaluator: 'per_call', selectedSet: 'draft', rules: structuredClone(RULE_SETS), diagramPositions: {} }); res.json({ reset: true, diagramPositions: {} }); });
  app.use((error, _req, res, _next) => res.status(error.status || 400).json({ error: error.code || 'bad_request', message: error.status === 500 ? 'Unexpected server error.' : error.message }));
  return app;
}
