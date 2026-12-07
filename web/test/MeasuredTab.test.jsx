import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import MeasuredTab from '../src/MeasuredTab.jsx';

// Node owns the loopback issuer/door and its real Express test; jsdom consumes the actual redacted
// result exported by fixture.mjs (never a tenant or a .env). This isolates the React API contract.
let redactedRun;
beforeAll(async () => { redactedRun = (await import('../../test/real-ui-fixture.mjs')).default; });
const response = (status, data) => Promise.resolve({ status, data, json: async () => data });
const json = (data) => Promise.resolve({ ok: true, status: 200, json: async () => data });
describe('Real per-call measurement', () => {
  it('does not issue a run in Mock', async () => {
    const request = vi.spyOn(globalThis, 'fetch');
    render(<MeasuredTab source="mock" />);
    expect(screen.getByText('No Real measurement in Mock')).toBeInTheDocument();
    expect(request).not.toHaveBeenCalledWith('/api/run', expect.anything());
  });
  it('loads no result on the first Real page and reports an unavailable stored run honestly', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => response(404, { message: 'No Real comparison has completed in this mode.', run: null }));
    render(<MeasuredTab source="real" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('No Real comparison has completed');
    expect(screen.queryByText(/Same verdict with/)).not.toBeInTheDocument();
  });
  it('restores the server’s actual saved comparison on the first Real page', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, status: 200, json: async () => redactedRun });
    render(<MeasuredTab source="real" />);
    await screen.findByText(/Same verdict with and without the earlier call/);
    expect(screen.getByRole('button', { name: 'Run comparison again' })).toBeInTheDocument();
  });
  it('presents the actual loopback Real engine result, including both tool sequences', async () => {
    const request = vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => options.method === 'POST' && path === '/api/run' ? json(redactedRun) : response(404, { message: 'No Real comparison has completed in this mode.', run: null }));
    expect(redactedRun.complete).toBe(true);
    expect(redactedRun.measured.sameVerdict).toBe(true);
    render(<MeasuredTab source="real" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Run comparison' }));
    await vi.waitFor(() => expect(request).toHaveBeenCalledWith('/api/run', expect.objectContaining({ method: 'POST' })));
    await screen.findByText(/Same verdict with and without the earlier call/);
    expect(screen.getAllByText('200', { selector: '.measured-facts dd' })).toHaveLength(2);
    expect(screen.getAllByText(/200 \(allowed\)/, { selector: '.measured-facts dd' })).toHaveLength(1);
    expect(screen.getAllByText('allowed', { selector: '.measured-facts dd' })).toHaveLength(2);
    expect(screen.getAllByText('second', { selector: '.measured-facts dd' })).toHaveLength(2);
    expect(screen.getByText(/first: 200 \(allowed\)/)).toBeInTheDocument();
    expect(redactedRun.sequences.A.filter((hop) => hop.kind === 'grant')).toHaveLength(1);
    expect(redactedRun.sequences.B.filter((hop) => hop.kind === 'grant')).toHaveLength(1);
    expect(redactedRun.hops.map((hop) => hop.kind)).toEqual(['grant', 'tool', 'grant', 'tool', 'tool']);
    expect(document.body.textContent).not.toContain('stub-only-access-token');
    expect(document.body.textContent).not.toContain('test-only-secret-not-for-a-tenant');
    expect(request.mock.calls.filter(([path, options]) => path === '/api/run' && options?.method === 'POST')).toHaveLength(1);
    const panel = screen.getByTestId('evidence-column');
    expect(panel).toBeInTheDocument();
    for (const [view, marker, text] of [
      ['sequence', 'row-1', /Fresh token grant · sequence A/],
      ['reel', 'frame-1', /Fresh token grant · sequence A/],
      ['topology', 'topology-canvas', 'Identity provider'],
      ['tokens', 'tokens-view', 'Fresh token grant'],
      ['flow', 'flow-view', /Fresh token grant · sequence B/],
    ]) {
      fireEvent.click(screen.getByTestId(`evtab-${view}`));
      expect(await screen.findByTestId(marker)).toBeInTheDocument();
      if (text) expect(panel).toHaveTextContent(text);
      expect(request.mock.calls.filter(([path, options]) => path === '/api/run' && options?.method === 'POST')).toHaveLength(1);
    }
    fireEvent.click(screen.getByTestId('real-evidence').querySelector('[data-testid="frame-1"]'));
    expect(screen.getByTestId('step-detail')).toHaveTextContent('stub-only-access-token'.replace('stub-only-access-token', 'Fresh token grant'));
    expect(document.body.textContent).not.toContain('stub-only-access-token');
    expect(request.mock.calls.filter(([path, options]) => path === '/api/run' && options?.method === 'POST')).toHaveLength(1);
  });
  it('restores a saved Real comparison into the full page without a rerun', async () => {
    const request = vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => path === '/api/run' && options.method !== 'POST' ? json(redactedRun) : response(404, { message: 'No record.', record: null }));
    render(<MeasuredTab source="real" />);
    await screen.findByTestId('real-evidence');
    expect(screen.getByTestId('row-1')).toBeInTheDocument();
    expect(request.mock.calls.filter(([path, options]) => path === '/api/run' && options?.method === 'POST')).toHaveLength(0);
  });
  it('renders the actual refused B comparison as refused in the full Real evidence', async () => {
    const { refusedUiRun } = await import('../../test/real-ui-fixture.mjs');
    const refused = await refusedUiRun();
    expect(refused.measured.a.verdict).toBe('allowed');
    expect(refused.measured.b.verdict).toBe('refused');
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => path === '/api/run' && options.method !== 'POST' ? json(refused) : response(404, { message: 'No record.', record: null }));
    render(<MeasuredTab source="real" />);
    await screen.findByText(/Different verdicts, observed in this run/);
    fireEvent.click(screen.getByTestId('evtab-sequence'));
    // Shared evidence vocabulary: deny, not the server-only verdict "refused".
    expect(screen.getByTestId('row-5')).toHaveAttribute('data-verdict', 'deny');
    expect(screen.getByTestId('row-2')).toHaveAttribute('data-verdict', 'ok');
    expect(document.body.textContent).not.toContain('stub-only-access-token');
  });
  it('shows a structured incomplete failure, never a same-verdict conclusion', async () => {
    const run = { ...redactedRun, complete: false, error: { message: 'refused at the grant: the token endpoint did not issue a token; no tool verdict was measured.' }, measured: { sameVerdict: null, a: redactedRun.hops[0], b: null }, sequences: { A: [redactedRun.hops[0]], B: [] } };
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => options.method === 'POST' && path === '/api/run' ? response(403, { error: 'grant_refused', message: run.error.message, run }) : response(404, { message: 'No Real comparison has completed in this mode.', run: null }));
    render(<MeasuredTab source="real" />);
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Run comparison' }));
    await screen.findByText(/refused at the grant/);
    expect(screen.getAllByText(/Comparison incomplete/)[0]).toBeInTheDocument();
    expect(screen.queryByText(/Same verdict with/)).not.toBeInTheDocument();
  });
  it('does not restore the old comparison after switching to Mock', async () => {
    let resolve;
    vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise((done) => { resolve = done; }));
    const { rerender } = render(<MeasuredTab source="real" />);
    rerender(<MeasuredTab source="mock" />);
    resolve(json({ run: redactedRun }));
    expect(await screen.findByText('No Real measurement in Mock')).toBeInTheDocument();
    expect(screen.queryByText(/Same verdict with/)).not.toBeInTheDocument();
  });
  it('does not restore an in-flight comparison after Reset', async () => {
    let finish;
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => options.method === 'POST' ? new Promise((resolve) => { finish = resolve; }) : response(404, { message: 'No Real comparison has completed in this mode.', run: null }));
    const { rerender } = render(<MeasuredTab source="real" resetKey={0} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Run comparison' }));
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    rerender(<MeasuredTab source="real" resetKey={1} />);
    finish(json(redactedRun));
    expect(await screen.findByRole('alert')).toHaveTextContent('No Real comparison has completed');
    expect(screen.queryByText(/Same verdict with/)).not.toBeInTheDocument();
  });
  it('surfaces an unreachable server instead of keeping a stale measurement', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => options.method === 'POST' ? response(502, { message: 'Real upstream connection refused; the comparison is incomplete.', run: null }) : response(404, { message: 'No Real comparison has completed in this mode.', run: null }));
    render(<MeasuredTab source="real" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Run comparison' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('connection refused');
    expect(screen.queryByText(/Same verdict with/)).not.toBeInTheDocument();
  });
});
