import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import PolicyCheckTab from '../src/PolicyCheckTab.jsx';

const json = (body) => Promise.resolve({ ok: true, json: async () => body });
const sets = { draft: { label: 'Draft', rules: [] }, fixed: { label: 'Fixed', rules: [] } };
const checked = { total: 2592, checked: 2592, conflicts: [{}], shadowed: ['draft-shadowed'], unreachable: ['draft-unreachable'], gaps: [{}], guardedOverlaps: [], properties: {}, honesty: 'Every feasible request in this finite model was checked.' };

describe('policy check response ownership', () => {
  it('loads a rules revision and sends it with a subsequent whole-policy edit', async () => {
    const changed = structuredClone(sets);
    const request = vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => json(options.method === 'PUT'
      ? { selectedSet: 'draft', sets: changed, revision: 2, sessionRevision: 4 }
      : { selectedSet: 'draft', sets, revision: 7 }));
    const onSessionRevision = vi.fn();
    render(<PolicyCheckTab onSessionRevision={onSessionRevision} />);
    const input = await screen.findByLabelText('Session refund threshold ($0–$500)');
    fireEvent.change(input, { target: { value: '400' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply threshold' }));
    await vi.waitFor(() => expect(request).toHaveBeenCalledWith('/api/rules', expect.objectContaining({ method: 'PUT', body: JSON.stringify({ rules: changed, revision: 7 }) })));
    await vi.waitFor(() => expect(onSessionRevision).toHaveBeenCalledWith(4));
  });

  it('shows revision conflicts instead of treating a late old write as success', async () => {
    const conflict = { ok: false, status: 409, json: async () => ({ error: 'stale_rules', message: 'The policy changed after this edit began. Review the current rules, then retry.' }) };
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => options.method === 'PUT'
      ? Promise.resolve(conflict)
      : json({ selectedSet: 'draft', sets, revision: 1 }));
    render(<PolicyCheckTab />);
    await screen.findByRole('button', { name: 'Check', exact: true });
    fireEvent.change(screen.getByLabelText('Session refund threshold ($0–$500)'), { target: { value: '400' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply threshold' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('policy changed after this edit began');
  });

  it('does not apply an old Draft check after Fixed is selected', async () => {
    let finish;
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => {
      if (path === '/api/check') return new Promise((resolve) => { finish = resolve; });
      return json(path === '/api/rules' && options.method === 'PUT' ? { selectedSet: 'fixed', sets } : { selectedSet: 'draft', sets });
    });
    render(<PolicyCheckTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Check', exact: true }));
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    fireEvent.click(screen.getByRole('button', { name: 'Fixed — clean set' }));
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Fixed — clean set' })).toHaveAttribute('aria-pressed', 'true'));
    finish({ ok: true, json: async () => checked });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText('draft-shadowed', { exact: false })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Checked 2592 of 2592 requests' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check', exact: true })).toBeEnabled();
  });
  it('keeps the checked rule snapshot for counterexample replay', async () => {
    const replay = vi.fn();
    const result = { ...checked, pack: 'airlines', shadowed: [], unreachable: [], properties: { P1: { holds: false, counterexample: { outcome: 'permit', matches: [{ id: 'draft-p1-counterexample', effect: 'permit' }], defaultDenied: false, calls: [], request: { tool: 'send_email' } } } } };
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => json(path === '/api/check' ? result : { selectedSet: 'draft', sets }));
    render(<PolicyCheckTab onReplay={replay} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Check', exact: true }));
    fireEvent.click(await screen.findByRole('button', { name: 'Replay counterexample' }));
    expect(replay).toHaveBeenCalledWith(expect.objectContaining({ set: 'draft', pack: 'airlines', rules: [], property: 'P1', counterexampleOutcome: 'permit', counterexampleMatches: [{ id: 'draft-p1-counterexample', effect: 'permit' }], defaultDenied: false }));
  });
});
