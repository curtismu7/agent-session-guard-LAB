import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AgentRunTab from '../src/AgentRunTab.jsx';

const reveal = vi.hoisted(() => ({ held: false }));
vi.mock('../src/agent-run/useRevealedHops.js', () => ({ default: ({ hops }) => ({
  shown: hops.slice(0, reveal.held ? hops.length : 1), revealed: reveal.held ? hops.length : 1,
  total: hops.length, playing: !reveal.held, held: reveal.held, done: false,
  last: hops.at(-1), replay: vi.fn(), skip: vi.fn(),
}) }));
const first = { id: 'step-1', n: 1, title: 'Refund the first amount', verdict: 'allowed', reason: 'allowed', request: { body: { tool: 'issue_refund' } }, response: {} };
const held = { id: 'step-2', n: 2, title: 'Hold the second refund', verdict: 'held', reason: 'Approval needed', request: { body: { tool: 'issue_refund' } }, response: {} };

describe('human approval timing', () => {
  beforeEach(() => { reveal.held = false; });
  const heldResponse = { ok: true, json: async () => ({ record: null, madeCall: true, run: { id: 'held-run', hops: [first, held], awaitingApproval: true, reply: 'Approval needed.' }, session: { pii_read: false, identity_verified: false, refund_total: 300, external_sends: 0 } }) };
  const hold = async (fetch) => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(fetch);
    const props = { pack: 'airlines', evaluator: 'session', onEvaluator: vi.fn(), prompts: ['Refund twice'] };
    const { rerender } = render(<AgentRunTab {...props} />);
    reveal.held = true;
    fireEvent.click(screen.getByRole('button', { name: 'Refund twice' }));
    expect(await screen.findByTestId('beat')).toBeInTheDocument();
    return { props, rerender };
  };
  it('does not offer approval before the held call is drawn', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(heldResponse);
    const props = { pack: 'airlines', evaluator: 'session', onEvaluator: vi.fn(), prompts: ['Refund twice'] };
    const { rerender } = render(<AgentRunTab {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Refund twice' }));
    await waitFor(() => expect(screen.getByTestId('evidence-count')).toHaveTextContent('1 of 2 calls'));
    expect(screen.queryByTestId('beat')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve', exact: true })).not.toBeInTheDocument();
    reveal.held = true;
    rerender(<AgentRunTab {...props} />);
    expect(await screen.findByTestId('beat')).toBeInTheDocument();
  });
  it('does not restore a held chat or revision after a failed New session', async () => {
    let finishChat;
    let finishSession;
    const onSessionRevision = vi.fn();
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options) => {
      if (path === '/api/chat' && !JSON.parse(options?.body || '{}').approve) return new Promise((resolve) => { finishChat = resolve; });
      if (path === '/api/session/new') return new Promise((resolve) => { finishSession = resolve; });
      return Promise.resolve({ ok: true, json: async () => ({ record: null }) });
    });
    render(<AgentRunTab pack="airlines" evaluator="session" onSessionRevision={onSessionRevision} prompts={['Refund twice']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Refund twice' }));
    fireEvent.click(screen.getByRole('button', { name: 'New session', exact: true }));
    finishSession({ ok: false, status: 503, json: async () => ({ message: 'Session unavailable', sessionRevision: 9 }) });
    expect(await screen.findByRole('alert')).toHaveTextContent('Session unavailable');
    finishChat(heldResponse);
    await waitFor(() => expect(screen.queryByTestId('beat')).not.toBeInTheDocument());
    expect(screen.queryByText('Approval needed.')).not.toBeInTheDocument();
    expect(onSessionRevision).not.toHaveBeenCalled();
    expect(screen.getByTestId('composer-send')).toBeEnabled();
  });

  for (const cancellation of ['New session', 'Reset']) {
    it(`does not show a late no_hold error after ${cancellation} cancels approval`, async () => {
      let finish;
      const { props, rerender } = await hold((path, options) => {
        if (path === '/api/chat' && JSON.parse(options.body).approve) return new Promise((resolve) => { finish = resolve; });
        if (path === '/api/session/new') return Promise.resolve({ ok: true, json: async () => ({ session: { pii_read: false, identity_verified: false, refund_total: 0, external_sends: 0 } }) });
        if (path.startsWith('/api/run-observability')) return Promise.resolve({ ok: true, json: async () => ({ record: null }) });
        return Promise.resolve(heldResponse);
      });
      fireEvent.click(screen.getByTestId('beat-approve'));
      await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
      if (cancellation === 'New session') fireEvent.click(screen.getByRole('button', { name: 'New session', exact: true }));
      else rerender(<AgentRunTab {...props} resetKey={1} />);
      finish({ ok: false, status: 409, json: async () => ({ error: 'no_hold', message: 'This session has no refund hold to approve.' }) });
      await waitFor(() => expect(screen.queryByTestId('beat')).not.toBeInTheDocument());
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(globalThis.fetch).toHaveBeenCalledWith('/api/chat', expect.objectContaining({ body: JSON.stringify({ approve: true, evaluator: 'session', holdId: 'held-run', sessionRevision: 0 }) }));
    });
  }
});
