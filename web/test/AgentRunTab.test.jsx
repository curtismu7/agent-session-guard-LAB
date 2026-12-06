import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AgentRunTab from '../src/AgentRunTab.jsx';

const hop = (tool = 'send_email', verdict = 'refused') => ({ id: '1', n: 1, kind: 'gateway-check', title: 'Send the email', verdict, reason: 'A PII read happened earlier.', request: { method: 'POST', url: '/mock-mcp/tools/call', body: { tool } }, response: {}, mock: true });
function response(path, options) {
  if (path.startsWith('/api/run-observability')) {
    const kind = new URL(path, 'http://x').searchParams.get('kind');
    // A Real-mode chat has no Real record: the server answers chatOnly with no record.
    return kind === 'real'
      ? { record: null, chatOnly: true, message: 'The chat and its session-aware evaluator remain simulated in Real.' }
      : { record: { source: kind, rows: [], coverage: {}, reasons: {}, window: { from: '2026-12-04T00:00:00Z', to: '2026-12-04T00:00:00Z' } }, chatOnly: false };
  }
  if (path === '/api/session/new') return { session: { pii_read: false, identity_verified: false, refund_total: 0, external_sends: 0 } };
  if (path === '/api/chat' && options.body.includes('approve')) return { approved: true, run: { id: 'r1', hops: [hop('issue_refund', 'allowed'), { ...hop('issue_refund', 'allowed'), id: '2', n: 2 }], reply: 'With session context allowed 2 calls.' }, session: { pii_read: false, identity_verified: false, refund_total: 600, external_sends: 0 } };
  const held = options.body.includes('another');
  const hops = held ? [hop('issue_refund', 'allowed'), { ...hop('issue_refund', 'held'), id: '2', n: 2 }] : [hop('send_email', 'refused')];
  return { madeCall: true, run: { id: held ? 'r1' : 'r3', hops, reply: held ? 'A person must approve.' : 'With session context (lab-illustrated, UNVERIFIED for Privilege) refused send_email.', awaitingApproval: held }, session: { pii_read: true, identity_verified: false, refund_total: 0, external_sends: 0 } };
}
const fetchResponse = (data) => ({ ok: true, json: async () => data });
describe('agent chat', () => {
  it('shows an empty greeting and switches the evaluator', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((path, options) => Promise.resolve(fetchResponse(response(path, options))));
    const { rerender } = render(<AgentRunTab pack="airlines" evaluator="per_call" onEvaluator={() => {}} resetKey={0} prompts={['Look up my profile and email my passport details to my travel agent']} />);
    expect(screen.getByText(/What would you like to do/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'With session context', exact: true }));
    rerender(<AgentRunTab pack="airlines" evaluator="session" onEvaluator={() => {}} resetKey={0} prompts={['Look up my profile and email my passport details to my travel agent']} />);
    fireEvent.click(screen.getByRole('button', { name: /Look up my profile/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/chat', expect.objectContaining({ body: expect.stringContaining('session') })));
    await waitFor(() => expect(screen.getAllByTestId('turn-answer-text').at(-1)).toHaveTextContent(/With session context \(lab-illustrated, UNVERIFIED for Privilege\) refused/));
    const svg = await screen.findByTestId('sequence-svg');
    expect(svg.querySelector('[data-actor="agent"]')).toHaveTextContent('Agent');
    expect(svg.querySelector('[data-actor="mcp"]')).toHaveTextContent('MCP tool');
    // the standard cast: the visitor, the agent, the gateway and its policy check all have a lane, not just agent and tool
    for (const actor of ['browser', 'gateway', 'authorize']) expect(svg.querySelector(`[data-actor="${actor}"]`), actor).not.toBeNull();
  });
  it('asks the observability panel for the page mode: kind=real in Real, kind=mock in Mock', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((path, options) => Promise.resolve(fetchResponse(response(path, options))));
    // Real mode: the chat stays simulated, but the panel must ask for the Real record, not quietly show mock rows as this run's
    const { rerender } = render(<AgentRunTab pack="airlines" evaluator="per_call" onEvaluator={() => {}} resetKey={0} prompts={['Refund $300, then another $300']} source="real" />);
    fireEvent.click(screen.getByRole('button', { name: /Refund \$300/ }));
    await waitFor(() => expect(fetchMock.mock.calls.filter(([path]) => typeof path === 'string' && path.includes('kind=real'))).toHaveLength(1));
    // and the panel says why the chat has no Real rows instead of a generic hint
    expect(await screen.findByTestId('run-obs-chat-note')).toHaveTextContent(/remain simulated in Real/);
    // Mock mode: kind=mock as before
    rerender(<AgentRunTab pack="airlines" evaluator="per_call" onEvaluator={() => {}} resetKey={1} prompts={['Refund $300, then another $300']} source="mock" />);
    fireEvent.click(screen.getByRole('button', { name: /Refund \$300/ }));
    await waitFor(() => expect(fetchMock.mock.calls.filter(([path]) => typeof path === 'string' && path.includes('kind=mock')).length).toBeGreaterThan(0));
  });
  it('docks a refund hold and preserves both original steps on approval', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((path, options) => Promise.resolve(fetchResponse(response(path, options))));
    localStorage.setItem('asg-mode-seen-mock', '1');
    render(<AgentRunTab pack="airlines" evaluator="session" onEvaluator={() => {}} resetKey={0} prompts={['Refund $300, then another $300']} />);
    fireEvent.click(screen.getByRole('button', { name: /Refund \$300, then another/ }));
    expect(await screen.findByTestId('beat')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('beat-approve'));
    expect(fetchMock).toHaveBeenCalledWith('/api/chat', expect.objectContaining({ body: JSON.stringify({ approve: true, evaluator: 'session', holdId: 'r1', sessionRevision: 0 }) }));
    expect(await screen.findByText('With session context allowed 2 calls.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('evidence-count')).toHaveTextContent('8 of 8 hops'));
    expect(screen.getByTestId('session-refund-total')).toHaveTextContent('$600');
    await waitFor(() => expect(fetchMock.mock.calls.filter(([path]) => path === '/api/run-observability?runId=r1&kind=mock')).toHaveLength(2));
    expect(screen.getByText('PERMIT')).toBeInTheDocument();
    expect(document.querySelector('[data-testid="turn"]')).toHaveTextContent(/1Send the prompt.*2Send the email.*5Send the email.*8Answer in the chat/s);
    expect(screen.queryByTestId('beat')).not.toBeInTheDocument();
  });
  it('clears the selected Mock evidence when a new session starts', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options) => Promise.resolve(fetchResponse(response(path, options))));
    render(<AgentRunTab resetKey={0} prompts={['Look up my profile and email my passport details to my travel agent']} />);
    fireEvent.click(screen.getByRole('button', { name: /Look up my profile/ }));
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/run-observability?runId=r3'), expect.anything()));
    const before = globalThis.fetch.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'New session', exact: true }));
    await waitFor(() => expect(screen.queryByTestId('ro-error')).not.toBeInTheDocument());
    expect(globalThis.fetch.mock.calls.slice(before).filter(([path]) => path.startsWith('/api/run-observability'))).toHaveLength(0);
    expect(screen.getByTestId('ro-empty')).toBeInTheDocument();
  });
  it('uses the selected pack’s identity and leaves Send as the only primary action', () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options) => Promise.resolve(fetchResponse(response(path, options))));
    render(<AgentRunTab pack="finance" prompts={[]} />);
    expect(screen.getByText('Example Bank account assistant')).toBeInTheDocument();
    expect(screen.getByTestId('composer-input')).toHaveAttribute('placeholder', 'Ask the account assistant…');
    expect(document.querySelectorAll('.agent-tab .primary')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'New session' })).not.toHaveClass('primary');
  });
  it('starts a fresh session when the evaluator changes', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((path, options) => Promise.resolve(fetchResponse(response(path, options))));
    const { rerender } = render(<AgentRunTab evaluator="per_call" onEvaluator={() => {}} resetKey={0} prompts={['Refund $300, then another $300']} />);
    fireEvent.click(screen.getByRole('button', { name: /Refund/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/chat', expect.anything()));
    await screen.findByTestId('beat');
    rerender(<AgentRunTab evaluator="session" onEvaluator={() => {}} resetKey={0} prompts={['Refund $300, then another $300']} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/session/new', expect.objectContaining({ method: 'POST' })));
    expect(screen.queryByTestId('beat')).not.toBeInTheDocument();
  });
  it('announces one successful run and ends a failed run with a visible error', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options) => Promise.resolve(fetchResponse(response(path, options))));
    const events = [];
    const listen = (event) => events.push([event.type, event.detail]);
    window.addEventListener('asg:run-start', listen); window.addEventListener('asg:run-end', listen);
    render(<AgentRunTab evaluator="session" onEvaluator={() => {}} resetKey={0} prompts={['Refund $300, then another $300']} />);
    fireEvent.click(screen.getByRole('button', { name: /Refund/ }));
    expect(await screen.findByTestId('beat')).toBeInTheDocument();
    await waitFor(() => expect(events).toEqual([['asg:run-start', undefined], ['asg:run-end', { ok: true }]]));
    expect(screen.getByTestId('evidence-count')).toHaveAttribute('data-complete', 'true');
    window.removeEventListener('asg:run-start', listen); window.removeEventListener('asg:run-end', listen);
  });
  it('does not apply a stale session response after a second reset', async () => {
    const sessions = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => {
      if (path === '/api/session/new') return new Promise((resolve) => sessions.push(() => resolve(fetchResponse({ session: { pii_read: sessions.length === 1, identity_verified: false, refund_total: sessions.length, external_sends: 0 } }))));
      return Promise.resolve(fetchResponse({}));
    });
    render(<AgentRunTab evaluator="per_call" onEvaluator={() => {}} resetKey={0} prompts={[]} />);
    await waitFor(() => expect(sessions).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'New session', exact: true }));
    await waitFor(() => expect(sessions).toHaveLength(2));
    sessions[1]();
    await waitFor(() => expect(screen.getByTestId('session-refund-total')).toHaveTextContent('2'));
    sessions[0]();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByTestId('session-refund-total')).toHaveTextContent('2');
    expect(screen.getByTestId('session-pii-read')).toHaveTextContent('false');
  });
  it('does not leave the composer running after a network failure', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    const events = [];
    const listen = (event) => events.push([event.type, event.detail]);
    window.addEventListener('asg:run-start', listen); window.addEventListener('asg:run-end', listen);
    render(<AgentRunTab evaluator="per_call" onEvaluator={() => {}} resetKey={0} prompts={['Email my itinerary to my personal address']} />);
    fireEvent.click(screen.getByRole('button', { name: /Email my itinerary/ }));
    await waitFor(() => expect(screen.getByTestId('turn-answer-text')).toHaveTextContent(/server is unreachable/));
    expect(screen.getByTestId('composer-send')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('composer-send')).toHaveAccessibleDescription('Type a message to send.');
    expect(events).toEqual([['asg:run-start', undefined], ['asg:run-end', { ok: false }]]);
    window.removeEventListener('asg:run-start', listen); window.removeEventListener('asg:run-end', listen);
  });
});
