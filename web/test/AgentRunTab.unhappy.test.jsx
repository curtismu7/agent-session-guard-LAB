import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AgentRunTab from '../src/AgentRunTab.jsx';

const json = (body, ok = true, status = 200) => ({ ok, status, json: async () => body });
const session = { pii_read: false, identity_verified: false, refund_total: 0, external_sends: 0 };
const call = { tool: 'issue_refund', args: { amount: 500, reason: 'ordinary' } };
const requestsSessionReset = () => globalThis.fetch;
const hop = { id: '1', title: 'Refund', verdict: 'allowed', request: { body: call }, response: {}, reason: 'allowed', mock: true };

describe('agent unhappy paths and exact policy replay', () => {
  it('asks a neutral question rather than showing an authorization verdict', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ madeCall: false, question: 'Would you like an itinerary?', run: { id: 'none', hops: [] } }));
    render(<AgentRunTab prompts={[]} />);
    fireEvent.change(screen.getByTestId('composer-input'), { target: { value: 'book me a hotel' } });
    fireEvent.click(screen.getByTestId('composer-send'));
    expect(await screen.findByText('Would you like an itinerary?')).toBeInTheDocument();
    expect(screen.queryByText('PERMIT')).not.toBeInTheDocument();
    expect(screen.queryByText('DENY')).not.toBeInTheDocument();
    expect(screen.queryByText('ERROR')).not.toBeInTheDocument();
    expect(screen.getByTestId('evidence-count')).toHaveTextContent('nothing run yet');
  });
  it('replays the exact policy snapshot used by a non-P1 check', async () => {
    const requests = [];
    const rules = [{ id: 'read-itinerary', tool: 'get_itinerary', effect: 'permit', when: {} }];
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => {
      requests.push([path, JSON.parse(options.body || '{}')]);
      return Promise.resolve(json({ session, run: { id: 'replay-1', hops: [hop], reply: 'allowed 1 calls' } }));
    });
    const done = vi.fn();
    const replay = { property: 'P2', calls: [call], request: { tool: 'issue_refund' }, set: 'fixed', rules };
    const { rerender } = render(<AgentRunTab pack="finance" evaluator="per_call" replay={replay} onReplayDone={done} />);
    rerender(<AgentRunTab pack="finance" evaluator="session" replay={replay} onReplayDone={done} />);
    await screen.findByText('Replay the P2 counterexample');
    await vi.waitFor(() => expect(screen.getByTestId('session-pii-read')).toHaveTextContent('false'));
    expect(requests.filter(([path]) => path === '/api/session/new')).toHaveLength(0);
    expect(requests.filter(([path]) => path === '/api/replay')).toHaveLength(1);
    const [, replayRequest] = requests.find(([path]) => path === '/api/replay');
    expect(replayRequest).toMatchObject({ set: 'fixed', rules, pack: 'finance', calls: [call], request: { tool: 'issue_refund' } });
    expect(replayRequest.sessionRevision).toBe(0);
    expect(replayRequest.property).toBeUndefined();
    expect(replayRequest.mutation).toBeUndefined();
    expect(done).toHaveBeenCalledOnce();
  });
  it('reports replay failures without inserting a fabricated run and stops Story', async () => {
    const events = [];
    window.addEventListener('asg:run-end', (event) => events.push(event.detail));
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => Promise.resolve(path === '/api/replay' ? json({ error: 'bad_replay_rules', message: 'Replay the active checked policy.' }, false, 400) : json({ session })));
    render(<AgentRunTab replay={{ property: 'P2', calls: [call], rules: [] }} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Replay the active checked policy.');
    expect(screen.queryByTestId('turn-answer-text')).not.toBeInTheDocument();
    await waitFor(() => expect(events).toContainEqual({ ok: false }));
    expect(requestsSessionReset()).not.toHaveBeenCalledWith('/api/session/new', expect.anything());
  });
  it('closes Story run ownership for the old replay after Reset without inserting its turn', async () => {
    let finish;
    const events = [];
    const listen = (event) => events.push([event.type, event.detail]);
    window.addEventListener('asg:run-start', listen); window.addEventListener('asg:run-end', listen);
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => path === '/api/replay' ? new Promise((resolve) => { finish = resolve; }) : Promise.resolve(json({ session })));
    const done = vi.fn();
    const { rerender } = render(<AgentRunTab resetKey={0} replay={{ calls: [call], rules: [] }} onReplayDone={done} />);
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    rerender(<AgentRunTab resetKey={1} onReplayDone={done} />);
    finish(json({ run: { id: 'stale', hops: [hop], reply: 'stale' } }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText('stale')).not.toBeInTheDocument();
    expect(screen.queryByTestId('turn-answer-text')).not.toBeInTheDocument();
    expect(events).toEqual([['asg:run-start', undefined], ['asg:run-end', { ok: false }]]);
    window.removeEventListener('asg:run-start', listen); window.removeEventListener('asg:run-end', listen);
  });
});
