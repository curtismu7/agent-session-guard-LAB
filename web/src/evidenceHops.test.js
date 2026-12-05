import { describe, expect, it } from 'vitest';
import { planPrompt, runPlannedCalls } from '../../server/src/agent.js';
import { CAST, evidenceHops, outcomeOf } from './evidenceHops.js';
import { ACTORS as LANES } from './evidence/lanes.js';

const run = (prompt, evaluator = 'per_call', extra = {}) => runPlannedCalls({ evaluator, calls: planPrompt(prompt).calls, ...extra });
const path = (hops) => hops.map((h) => `${h.from}>${h.to}:${h.verdict}`);

describe('evidenceHops: the standard Sequence cast', () => {
  it('draws prompt, then agent > gateway > policy > MCP tool per call, then the reply', () => {
    const r = run('Look up my profile and email my passport details to my travel agent');
    const hops = evidenceHops(r, { prompt: 'p' });
    expect(path(hops)).toEqual([
      'browser>agent:ok',
      'agent>gateway:ok', 'gateway>authorize:ok', 'gateway>mcp:ok',
      'agent>gateway:ok', 'gateway>authorize:ok', 'gateway>mcp:ok',
      'agent>browser:ok',
    ]);
    expect(hops.map((h) => h.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(hops.at(-1).answers).toBe(1);
    expect(outcomeOf(r.hops)).toBe('PERMIT');
  });

  it('a refusal is a hop back to the agent, and the tool it never reached is listed last as not run', () => {
    const r = run('Refund my cancelled flight', 'session');
    expect(r.hops.at(-1).verdict).toBe('refused');
    const hops = evidenceHops(r, { prompt: 'p' });
    const refused = hops.find((h) => h.kind === 'tool-refused');
    expect(refused).toMatchObject({ from: 'gateway', to: 'agent', verdict: 'deny' });
    expect(hops.find((h) => h.n === refused.answers)).toMatchObject({ from: 'agent', to: 'gateway' });
    expect(hops.at(-1)).toMatchObject({ from: 'gateway', to: 'mcp', verdict: 'skip', ran: false });
    expect(hops.filter((h) => h.to === 'mcp' && h.verdict !== 'skip')).toHaveLength(0);
    expect(outcomeOf(r.hops)).toBe('DENY');
  });

  it('a hold ends at its policy step; once approved the same steps keep their numbers and the run carries on', () => {
    const held = run('Refund $300, then another $300', 'session');
    expect(held.awaitingApproval).toBe(true);
    const before = evidenceHops(held, { prompt: 'p' });
    expect(before.at(-1)).toMatchObject({ from: 'gateway', to: 'authorize', verdict: 'held' });
    expect(outcomeOf(held.hops)).toBe('HOLD');
    // what app.js returns on approval: the same call records, the held one allowed with `resume`
    const approved = { ...held, hops: held.hops.map((h) => ({ ...h, verdict: 'allowed', ...(h.verdict === 'held' ? { resume: { at: 'now', allowed: true } } : {}) })), reply: 'ok' };
    const after = evidenceHops(approved, { prompt: 'p' });
    expect(after.slice(0, before.length - 1)).toEqual(before.slice(0, -1));
    expect(after[before.length - 1]).toMatchObject({ n: before.length, verdict: 'obligation' });
    expect(path(after.slice(before.length))).toEqual(['gateway>mcp:ok', 'agent>browser:ok']);
    expect(outcomeOf(approved.hops)).toBe('PERMIT');
  });

  it('every title is plain English and every actor is a known lane', () => {
    for (const prompt of ['Email my itinerary to my personal address', 'Verify me, then refund my cancelled flight', 'Refund my cancelled flight']) {
      for (const evaluator of ['per_call', 'session']) {
        for (const hop of evidenceHops(run(prompt, evaluator), { prompt })) {
          expect(hop.title).toMatch(/^[A-Z][a-z ]+[a-z]$/);
          expect(hop.title).not.toMatch(/tools\/call|_|\//);
          expect(LANES[hop.from], hop.from).toBeTruthy();
          expect(LANES[hop.to], hop.to).toBeTruthy();
        }
      }
    }
    for (const id of CAST) expect(LANES[id], id).toBeTruthy();
  });

  it('no calls, no hops', () => {
    expect(evidenceHops({ id: 'x', hops: [] }, { prompt: 'hi' })).toEqual([]);
    expect(outcomeOf([])).toBe(null);
  });
});
