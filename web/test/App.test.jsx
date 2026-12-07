import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App.jsx';
import { AIRLINE } from '../../server/src/brand/airlineBrand.js';

const storyState = vi.hoisted(() => ({ realMounts: 0, source: 'mock' }));
vi.mock('../src/StoryRoot.jsx', () => ({ default: ({ go }) => {
  if (storyState.source === 'real') storyState.realMounts += 1;
  return <div data-testid="story-root"><button onClick={() => go('agent')}>Story advance</button></div>;
} }));

const info = { source: 'mock', realAvailable: false, realMissing: ['PF_ISSUER'], realHelp: 'Owner: add valid Real settings to this lab’s own .env and restart.', packs: ['airlines', 'finance', 'health', 'retail'], chips: [], allPrompts: [], ceiling: 500 };
const sets = { draft: { label: 'Draft', rules: [] }, fixed: { label: 'Fixed', rules: [] } };

describe('application shell and policy check', () => {
  beforeEach(() => {
    localStorage.removeItem('asg.story.view');
    sessionStorage.clear();
    storyState.realMounts = 0;
    storyState.source = 'mock';
    window.history.replaceState(null, '', '/#agent');
  });
  it('explains unavailable Real and checks every model request', async () => {
    const checked = { total: 2592, checked: 2592, conflicts: [{}], shadowed: ['one'], unreachable: ['two'], gaps: [{}], guardedOverlaps: [], properties: { P1: { holds: false, counterexample: { outcome: 'permit', calls: [], request: {} } }, P2: { holds: true }, P3: { holds: true } }, honesty: "Checked every request in this lab's model. The AWS announcement describes formal automated reasoning over the policy set and possible call histories; this lab does not do that." };
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => Promise.resolve({ ok: true, json: async () => path === '/api/info' ? info : path === '/api/rules' ? { selectedSet: 'draft', sets } : path === '/api/check' ? checked : {} }));
    localStorage.setItem('asg-mode-seen-mock', '1');
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-disabled', 'true'));
    expect(screen.getByRole('heading', { level: 1, name: 'Agent session guard' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Sections' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Agent chat' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { level: 2, name: 'Agent chat and authorization evidence' })).toBeInTheDocument();
    expect(screen.getByTestId('mode-real')).toHaveAttribute('title', expect.stringContaining('PF_ISSUER'));
    // Phone uses one sheet copy; desktop keeps the canonical TopMenu control.
    expect(screen.getByTestId('mode-real-mobile')).toHaveAttribute('aria-disabled', 'true');
    // The shared toggle announces its initial Demo state. That must not remount it forever.
    expect(screen.getAllByTestId('story-toggle-demo')).toHaveLength(2);
    expect(screen.getAllByTestId('story-toggle-demo')[0]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(`${AIRLINE.shortName} travel assistant`, { exact: false })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('AirGuard');
  });
  it('keeps both toggles in Story while a persisted Story session initializes', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => Promise.resolve({ ok: true, json: async () => path === '/api/info' ? info : {} }));
    localStorage.setItem('asg.story.view', 'story');
    render(<App />);
    await screen.findByTestId('story-root');
    await waitFor(() => expect(screen.getAllByTestId('story-toggle-story')).toHaveLength(2));
    expect(screen.getAllByTestId('story-toggle-story').every((toggle) => toggle.getAttribute('aria-pressed') === 'true')).toBe(true);
    expect(document.querySelector('[data-testid="mode-modal"]')).toBeNull();
  });
  it('keeps a saved Story in Mock without issuing an extra mode-switch POST', async () => {
    const requests = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => {
      requests.push([path, options.method || 'GET']);
      return Promise.resolve({ ok: true, json: async () => path === '/api/info'
        ? { ...info, source: 'mock', sessionRevision: 0 }
        : path.startsWith('/api/run-observability') ? { record: null } : {} });
    });
    localStorage.setItem('asg.story.view', 'story');
    render(<App />);

    await screen.findByTestId('story-root');
    await waitFor(() => expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true'));
    expect(localStorage.getItem('asg.story.view')).toBe('story');
    expect(screen.getAllByTestId('story-toggle-story').every((toggle) => toggle.getAttribute('aria-pressed') === 'true')).toBe(true);
    expect(requests.some(([path, method]) => path === '/api/mode' && method === 'POST')).toBe(false);
  });
  it('rejects a saved Story and returns both controls to Demo after an information failure', async () => {
    const requests = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => {
      requests.push([path, options.method || 'GET']);
      return Promise.resolve(path === '/api/info'
        ? { ok: false, json: async () => ({ message: 'Information unavailable' }) }
        : { ok: true, json: async () => path.startsWith('/api/run-observability') ? { record: null } : {} });
    });
    localStorage.setItem('asg.story.view', 'story');
    render(<App />);

    await screen.findByText('Information unavailable');
    await waitFor(() => expect(screen.getAllByTestId('story-toggle-demo')).toHaveLength(2));
    expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
    expect(localStorage.getItem('asg.story.view')).toBe('demo');
    expect(screen.getAllByTestId('story-toggle-demo').every((toggle) => toggle.getAttribute('aria-pressed') === 'true')).toBe(true);
    expect(requests.some(([path, method]) => path === '/api/mode' && method === 'POST')).toBe(false);
  });
  it('rejects a pending manual Story request without entering after Real resolves, including ?story=1', async () => {
    let resolveInfo;
    const requests = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => {
      requests.push([path, options.method || 'GET']);
      if (path === '/api/info') return new Promise((resolve) => { resolveInfo = () => resolve({ ok: true, json: async () => ({ ...info, source: 'real', realAvailable: true, sessionRevision: 0 }) }); });
      if (path === '/api/mode') return Promise.resolve({ ok: true, json: async () => ({ source: 'mock', sessionRevision: 1 }) });
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });
    localStorage.setItem('asg.story.view', 'demo');
    window.history.replaceState(null, '', '/?story=1');
    render(<App />);
    await waitFor(() => expect(screen.getAllByTestId('story-toggle-story').every((toggle) => toggle.getAttribute('aria-pressed') === 'true')).toBe(true));
    expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByTestId('story-toggle-story')[0]);

    await waitFor(() => {
      const toggles = screen.getAllByTestId('story-toggle-demo');
      expect(toggles).toHaveLength(2);
      expect(toggles.every((toggle) => toggle.getAttribute('aria-pressed') === 'true')).toBe(true);
    });
    expect(localStorage.getItem('asg.story.view')).toBe('demo');
    expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
    expect(requests.some(([path]) => path === '/api/mode')).toBe(false);
    resolveInfo();
    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    expect(localStorage.getItem('asg.story.view')).toBe('demo');
    expect(window.location.search).toBe('');
    expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('story-toggle-demo').every((toggle) => toggle.getAttribute('aria-pressed') === 'true')).toBe(true);
    expect(requests.some(([path]) => path === '/api/mode')).toBe(false);
    fireEvent.click(screen.getAllByTestId('story-toggle-story')[0]);
    await waitFor(() => expect(requests.some(([path, method]) => path === '/api/mode' && method === 'POST')).toBe(true));
  });
  it('turns a saved Story off after a Real reload instead of starting Story in Real', async () => {
    const requests = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => {
      requests.push([path, options.method || 'GET']);
      return Promise.resolve({ ok: true, json: async () => path === '/api/info'
        ? { ...info, source: 'real', realAvailable: true, sessionRevision: 0 }
        : path.startsWith('/api/run-observability') ? { record: null } : {} });
    });
    localStorage.setItem('asg.story.view', 'story');
    render(<App />);

    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    await waitFor(() => expect(localStorage.getItem('asg.story.view')).toBe('demo'));
    expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('story-toggle-demo').every((toggle) => toggle.getAttribute('aria-pressed') === 'true')).toBe(true);
    expect(requests.some(([path, method]) => path === '/api/mode' && method === 'POST')).toBe(false);
    expect(document.querySelector('[data-testid="mode-modal"]')).toHaveAttribute('data-mode', 'real');
  });
  it('never mounts StoryRoot while restoring a saved Story in Real', async () => {
    storyState.source = 'real';
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => Promise.resolve({ ok: true, json: async () => path === '/api/info'
      ? { ...info, source: 'real', realAvailable: true, sessionRevision: 0 }
      : path.startsWith('/api/run-observability') ? { record: null } : {} }));
    localStorage.setItem('asg.story.view', 'story');
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    expect(storyState.realMounts).toBe(0);
  });
  it('enables the desktop Mock control after an info failure rejected a saved Story request', async () => {
    const requests = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => {
      requests.push([path, options.method || 'GET']);
      return Promise.resolve(path === '/api/info'
        ? { ok: false, json: async () => ({ message: 'Information unavailable' }) }
        : path === '/api/mode' ? { ok: true, json: async () => ({ source: 'mock', sessionRevision: 1 }) }
          : { ok: true, json: async () => path.startsWith('/api/run-observability') ? { record: null } : {} });
    });
    localStorage.setItem('asg.story.view', 'story');
    render(<App />);
    await screen.findByText('Information unavailable');
    await waitFor(() => expect(localStorage.getItem('asg.story.view')).toBe('demo'));
    const mock = screen.getByTestId('mode-mock');
    expect(mock).not.toHaveAttribute('aria-disabled');
    expect(mock).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(mock);
    await waitFor(() => expect(requests.some(([path, method]) => path === '/api/mode' && method === 'POST')).toBe(true));
  });
  it('makes the Real site panel explicit, and Story explicitly changes to simulated Mock', async () => {
    const requests = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => {
      requests.push([path, options.method || 'GET']);
      if (path === '/api/info') return Promise.resolve({ ok: true, json: async () => ({ ...info, source: 'real', realAvailable: true, sessionRevision: 0 }) });
      if (path === '/api/mode') return Promise.resolve({ ok: true, json: async () => ({ source: 'mock', sessionRevision: 3 }) });
      if (path.startsWith('/api/run-observability')) return Promise.resolve({ ok: true, json: async () => ({ record: null, chatOnly: true, message: 'The chat and its session-aware evaluator remain simulated in Real.' }) });
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });
    localStorage.setItem('asg-mode-seen-real', '1');
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByRole('link', { name: 'Measured', exact: true })).toBeInTheDocument();
    expect(screen.queryByText(/all agent calls are simulated/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByTestId('story-toggle-story')[0]);
    await screen.findByTestId('story-root');
    expect(requests.filter(([path, method]) => path === '/api/mode' && method === 'POST')).toHaveLength(1);
    expect(screen.getByTestId('story-mock-notice')).toHaveTextContent('simulated Mock run');
    await waitFor(() => expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByTestId('run-observability')).toHaveTextContent('Simulated');
    expect(requests.filter(([path, method]) => path === '/api/run' && method === 'POST')).toHaveLength(0);
  });
  it('confirms Story to layout only after the requested Real-to-Mock switch succeeds', async () => {
    let switchSucceeded = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => {
      if (path === '/api/mode') return Promise.resolve().then(() => { switchSucceeded = true; return { ok: true, json: async () => ({ source: 'mock', sessionRevision: 1 }) }; });
      return Promise.resolve({ ok: true, json: async () => path === '/api/info'
        ? { ...info, source: 'real', realAvailable: true, sessionRevision: 0 }
        : path.startsWith('/api/run-observability') ? { record: null } : {} });
    });
    const confirmed = [];
    const started = () => confirmed.push(switchSucceeded);
    window.addEventListener('story:started', started);
    try {
      render(<App />);
      await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
      fireEvent.click(screen.getAllByTestId('story-toggle-story')[0]);
      expect(confirmed).toEqual([]);
      await screen.findByTestId('story-root');
      expect(confirmed).toEqual([true]);
    } finally { window.removeEventListener('story:started', started); }
  });
  it('does not enter Story after a newer Demo choice while Real-to-Mock is pending', async () => {
    const requests = [];
    let finishSwitch;
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => {
      requests.push([path, options.method || 'GET']);
      if (path === '/api/mode') return new Promise((resolve) => {
        finishSwitch = () => resolve({ ok: true, json: async () => ({ source: 'mock', sessionRevision: 1 }) });
      });
      return Promise.resolve({ ok: true, json: async () => path === '/api/info'
        ? { ...info, source: 'real', realAvailable: true, sessionRevision: 0 }
        : path.startsWith('/api/run-observability') ? { record: null } : {} });
    });
    const started = vi.fn();
    window.addEventListener('story:started', started);
    try {
      render(<App />);
      await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
      fireEvent.click(screen.getAllByTestId('story-toggle-story')[0]);
      await waitFor(() => expect(requests.some(([path]) => path === '/api/mode')).toBe(true));
      // The duplicated desktop/mobile toggles remount together; click the current Demo control.
      fireEvent.click(screen.getAllByTestId('story-toggle-demo')[0]);
      finishSwitch();
      await waitFor(() => expect(requests.filter(([path]) => path === '/api/mode')).toHaveLength(1));
      await vi.waitFor(() => expect(screen.getAllByTestId('story-toggle-demo').every((toggle) => toggle.getAttribute('aria-pressed') === 'true')).toBe(true));
      expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
      expect(localStorage.getItem('asg.story.view')).toBe('demo');
      expect(started).not.toHaveBeenCalled();
      expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true');
    } finally { window.removeEventListener('story:started', started); }
  });
  it('a late Story request cannot override the app’s explicit Demo exit event', async () => {
    let finishStory;
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => {
      if (path === '/api/mode') return new Promise((resolve) => { finishStory = () => resolve({ ok: true, json: async () => ({ source: 'mock', sessionRevision: 1 }) }); });
      return Promise.resolve({ ok: true, json: async () => path === '/api/info'
        ? { ...info, source: 'real', realAvailable: true, sessionRevision: 0 }
        : path.startsWith('/api/run-observability') ? { record: null } : {} });
    });
    const started = vi.fn();
    window.addEventListener('story:started', started);
    try {
      render(<App />);
      await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
      fireEvent.click(screen.getAllByTestId('story-toggle-story')[0]);
      await waitFor(() => expect(finishStory).toBeTypeOf('function'));
      window.dispatchEvent(new CustomEvent('story:view', { detail: { on: false } }));
      finishStory();
      await waitFor(() => expect(localStorage.getItem('asg.story.view')).toBe('demo'));
      expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
      expect(started).not.toHaveBeenCalled();
    } finally { window.removeEventListener('story:started', started); }
  });
  it('adopts the mode-change revision even when the evaluator is unchanged', async () => {
    let revision = 0;
    const requests = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => {
      const body = JSON.parse(options.body || '{}'); requests.push([path, body]);
      if (path === '/api/mode') { revision += 1; return Promise.resolve({ ok: true, json: async () => ({ source: 'mock', sessionRevision: revision }) }); }
      if (path === '/api/session/new' || path === '/api/reset') { revision += 1; return Promise.resolve({ ok: true, json: async () => ({ session: { pii_read: false, identity_verified: false, refund_total: 0, external_sends: 0 }, sessionRevision: revision }) }); }
      if (path === '/api/chat') { revision = body.sessionRevision; return Promise.resolve({ ok: true, json: async () => ({ madeCall: false, question: 'Done', run: { id: 'r', hops: [] }, sessionRevision: revision }) }); }
      return Promise.resolve({ ok: true, json: async () => path === '/api/info' ? { ...info, source: 'real', realAvailable: true, sessionRevision: 0 } : path.startsWith('/api/run-observability') ? { record: null } : {} });
    });
    localStorage.setItem('asg-mode-seen-mock', '1');
    render(<App />);
    await screen.findByRole('button', { name: 'Per call', exact: true });
    await waitFor(() => expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'false'));
    fireEvent.click(screen.getByTestId('mode-mock'));
    await vi.waitFor(() => expect(requests.filter(([path]) => path === '/api/mode')).toHaveLength(1));
    await vi.waitFor(() => expect(screen.getByTestId('session-refund-total')).toHaveTextContent('$0'));
    fireEvent.change(screen.getByTestId('composer-input'), { target: { value: 'unknown request' } });
    fireEvent.click(screen.getByTestId('composer-send'));
    await vi.waitFor(() => expect(requests.filter(([path]) => path === '/api/chat')).toHaveLength(1));
    expect(requests.find(([path]) => path === '/api/chat')[1].sessionRevision).toBe(revision);
    expect(requests.filter(([path]) => path === '/api/mode')).toHaveLength(1);
    expect(revision).toBe(1);
  });
  it('does not let an unmounted Agent restore an older revision after a policy edit', async () => {
    let finishSession;
    let seenRevision;
    const requests = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => {
      const body = JSON.parse(options.body || '{}');
      requests.push([path, body]);
      if (path === '/api/session/new') return new Promise((resolve) => { finishSession = resolve; seenRevision = body.sessionRevision; });
      if (path === '/api/rules' && options.method === 'PUT') return Promise.resolve({ ok: true, json: async () => ({ selectedSet: 'fixed', sets, revision: 2, sessionRevision: 6 }) });
      if (path === '/api/chat') {
        expect(body.sessionRevision).toBe(6);
        return Promise.resolve({ ok: true, json: async () => ({ madeCall: false, question: 'Done', run: { id: 'current', hops: [] }, sessionRevision: 6 }) });
      }
      return Promise.resolve({ ok: true, json: async () => path === '/api/info' ? { ...info, sessionRevision: 0 } : path === '/api/rules' ? { selectedSet: 'draft', sets, revision: 1, sessionRevision: 0 } : path.startsWith('/api/run-observability') ? { record: null } : {} });
    });
    localStorage.setItem('asg-mode-seen-mock', '1');
    render(<App />);
    const newButton = await screen.findByRole('button', { name: 'New session', exact: true });
    fireEvent.click(newButton);
    await vi.waitFor(() => expect(finishSession).toBeTypeOf('function'));
    fireEvent.click(screen.getByRole('link', { name: 'Policy check', exact: true }));
    const fixed = await screen.findByRole('button', { name: 'Fixed — clean set', exact: true });
    await waitFor(() => expect(fixed).toBeEnabled());
    fireEvent.click(fixed);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Fixed — clean set', exact: true })).toHaveAttribute('aria-pressed', 'true'));
    finishSession({ ok: true, json: async () => ({ sessionRevision: seenRevision ?? 2, session: { pii_read: false, identity_verified: false, refund_total: 0, external_sends: 0 } }) });
    fireEvent.click(screen.getByRole('link', { name: 'Agent chat', exact: true }));
    const input = await screen.findByTestId('composer-input');
    fireEvent.change(input, { target: { value: 'unknown request' } });
    fireEvent.click(screen.getByTestId('composer-send'));
    await waitFor(() => expect(requests.filter(([path]) => path === '/api/chat')).toHaveLength(1));
    expect(requests.find(([path]) => path === '/api/chat')[1].sessionRevision).toBe(6);
  });

  it('closes the shared phone sheet when Story switches sections', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => Promise.resolve({ ok: true, json: async () => path === '/api/info' ? info : path === '/api/rules' ? { selectedSet: 'draft', sets } : {} }));
    localStorage.setItem('asg-mode-seen-mock', '1');
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('menu-button')).toHaveAttribute('aria-expanded', 'false'));
    fireEvent.click(screen.getByTestId('menu-button'));
    const sheet = screen.getByTestId('menu-sheet');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Story', exact: true }));
    await screen.findByTestId('story-root');
    fireEvent.click(screen.getByRole('button', { name: 'Story advance' }));
    await waitFor(() => expect(screen.queryByTestId('menu-sheet')).not.toBeInTheDocument());
    expect(screen.getByTestId('menu-button')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getAllByTestId('story-toggle-story').every((toggle) => toggle.getAttribute('aria-pressed') === 'true')).toBe(true);
  });
  it('closes the shared phone sheet after navigating', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => Promise.resolve({ ok: true, json: async () => path === '/api/info' ? info : path === '/api/rules' ? { selectedSet: 'draft', sets } : {} }));
    localStorage.setItem('asg-mode-seen-mock', '1');
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('menu-button')).toHaveAttribute('aria-expanded', 'false'));
    fireEvent.click(screen.getByTestId('menu-button'));
    const sheet = screen.getByTestId('menu-sheet');
    fireEvent.click(within(sheet).getByRole('link', { name: 'Policy check' }));
    await waitFor(() => expect(screen.queryByTestId('menu-sheet')).not.toBeInTheDocument());
    expect(screen.getByTestId('menu-button')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('heading', { name: 'Check the whole declared model' })).toBeInTheDocument();
  });
});
