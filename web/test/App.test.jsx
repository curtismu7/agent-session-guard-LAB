import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App.jsx';
import AgentRunTab, { AgentRunTabProbe } from '../src/AgentRunTab.jsx';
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
    expect(screen.getByTestId('shell-brand')).toHaveTextContent('Agent session guard');
    expect(screen.getByRole('navigation', { name: 'Lab sections' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Agent chat' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { level: 2, name: 'Agent chat and authorization evidence' })).toBeInTheDocument();
    expect(screen.getByTestId('mode-real')).toHaveAttribute('title', expect.stringContaining('PF_ISSUER'));
    // Phone uses one sheet copy; desktop keeps the canonical TopMenu control.
    fireEvent.click(screen.getByTestId('menu-button'));
    expect(screen.getByTestId('sheet-mode-real')).toHaveAttribute('aria-disabled', 'true');
    expect(within(screen.getByTestId('sheet-story-toggle')).getByRole('button', { name: 'Demo' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByTestId('menu-button'));
    // The controlled menu announces its initial Demo state. That must not remount it forever.
    expect(screen.getByTestId('story-toggle-demo')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(`${AIRLINE.shortName} travel assistant`, { exact: false })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('AirGuard');
  });
  it('keeps both toggles in Story while a persisted Story session initializes', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => Promise.resolve({ ok: true, json: async () => path === '/api/info' ? info : {} }));
    localStorage.setItem('asg.story.view', 'story');
    render(<App />);
    await screen.findByTestId('story-root');
    await waitFor(() => expect(screen.getByTestId('story-toggle-story')).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.click(screen.getByTestId('menu-button'));
    expect(within(screen.getByTestId('sheet-story-toggle')).getByRole('button', { name: 'Story' })).toHaveAttribute('aria-pressed', 'true');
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
    expect(screen.getByTestId('story-toggle-story')).toHaveAttribute('aria-pressed', 'true');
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
    await waitFor(() => expect(screen.getByTestId('story-toggle-demo')).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
    expect(localStorage.getItem('asg.story.view')).toBe('demo');
    expect(screen.getByTestId('story-toggle-demo')).toHaveAttribute('aria-pressed', 'true');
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
    await waitFor(() => expect(screen.getByTestId('story-toggle-story')).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('story-toggle-demo'));
    await waitFor(() => expect(screen.getByTestId('story-toggle-demo')).toHaveAttribute('aria-pressed', 'true'));
    expect(localStorage.getItem('asg.story.view')).toBe('demo');
    expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
    expect(requests.some(([path]) => path === '/api/mode')).toBe(false);
    resolveInfo();
    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    expect(localStorage.getItem('asg.story.view')).toBe('demo');
    expect(window.location.search).toBe('');
    expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
    expect(screen.getByTestId('story-toggle-demo')).toHaveAttribute('aria-pressed', 'true');
    expect(requests.some(([path]) => path === '/api/mode')).toBe(false);
    fireEvent.click(screen.getByTestId('story-toggle-story'));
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
    expect(screen.getByTestId('story-toggle-demo')).toHaveAttribute('aria-pressed', 'true');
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
    fireEvent.click(screen.getByTestId('story-toggle-story'));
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
      fireEvent.click(screen.getByTestId('story-toggle-story'));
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
      fireEvent.click(screen.getByTestId('story-toggle-story'));
      await waitFor(() => expect(requests.some(([path]) => path === '/api/mode')).toBe(true));
      // The controlled Story choice supersedes the outstanding Real-to-Mock request.
      fireEvent.click(screen.getByTestId('story-toggle-demo'));
      await waitFor(() => expect(screen.getByTestId('story-toggle-demo')).toHaveAttribute('aria-pressed', 'true'));
      finishSwitch();
      await waitFor(() => expect(localStorage.getItem('asg.story.view')).toBe('demo'));
      expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
      expect(started).not.toHaveBeenCalled();
      expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true');
    } finally { window.removeEventListener('story:started', started); }
  });
  it('a direct desktop Mock choice cancels a saved Story before delayed info resolves', async () => {
    let finishInfo;
    const started = vi.fn();
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => {
      if (path === '/api/info') return new Promise((resolve) => { finishInfo = () => resolve({ ok: true, json: async () => ({ ...info, source: 'real', realAvailable: true, sessionRevision: 0 }) }); });
      return Promise.resolve({ ok: true, json: async () => path === '/api/mode'
        ? { source: 'mock', sessionRevision: 1 }
        : path.startsWith('/api/run-observability') ? { record: null } : {} });
    });
    window.addEventListener('story:started', started);
    try {
      localStorage.setItem('asg.story.view', 'story');
      render(<App />);
      await waitFor(() => expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'false'));
      fireEvent.click(screen.getByTestId('mode-mock'));
      await waitFor(() => expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true'));
      expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
      await waitFor(() => expect(screen.getByTestId('story-toggle-demo')).toHaveAttribute('aria-pressed', 'true'));
      expect(localStorage.getItem('asg.story.view')).toBe('demo');
      finishInfo();
      fireEvent.click(screen.getByTestId('view-menu'));
      await waitFor(() => expect(screen.getByTestId('view-vertical-airlines')).toHaveAttribute('aria-pressed', 'true'));
      expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true');
      expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
      expect(started).not.toHaveBeenCalled();
    } finally { window.removeEventListener('story:started', started); }
  });
  it('replays the latest queued Story when storage is blocked', async () => {
    let finishSwitch;
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (key === 'asg.story.view') throw new Error('Storage blocked');
      setItem.call(this, key, value);
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => {
      if (path === '/api/mode') return new Promise((resolve) => { finishSwitch = () => resolve({ ok: true, json: async () => ({ source: 'mock', sessionRevision: 1 }) }); });
      return Promise.resolve({ ok: true, json: async () => path === '/api/info'
        ? { ...info, source: 'real', realAvailable: true, sessionRevision: 0 }
        : path.startsWith('/api/run-observability') ? { record: null } : {} });
    });
    const started = vi.fn();
    window.addEventListener('story:started', started);
    try {
      render(<App />);
      await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
      fireEvent.click(screen.getByTestId('story-toggle-story'));
      await waitFor(() => expect(finishSwitch).toBeTypeOf('function'));
      fireEvent.click(screen.getByTestId('story-toggle-demo'));
      await waitFor(() => expect(screen.getByTestId('story-toggle-demo')).toHaveAttribute('aria-pressed', 'true'));
      fireEvent.click(screen.getByTestId('story-toggle-story'));
      finishSwitch();
      await screen.findByTestId('story-root');
      expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByTestId('story-mock-notice')).toHaveTextContent('simulated Mock run');
      expect(started).toHaveBeenCalledTimes(1);
    } finally { window.removeEventListener('story:started', started); }
  });
  it('enters Story after a newer Story click follows a pending Demo choice', async () => {
    let finishSwitch;
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => {
      if (path === '/api/mode') return new Promise((resolve) => { finishSwitch = () => resolve({ ok: true, json: async () => ({ source: 'mock', sessionRevision: 1 }) }); });
      return Promise.resolve({ ok: true, json: async () => path === '/api/info'
        ? { ...info, source: 'real', realAvailable: true, sessionRevision: 0 }
        : path.startsWith('/api/run-observability') ? { record: null } : {} });
    });
    const started = vi.fn();
    window.addEventListener('story:started', started);
    try {
      render(<App />);
      await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
      fireEvent.click(screen.getByTestId('story-toggle-story'));
      await waitFor(() => expect(finishSwitch).toBeTypeOf('function'));
      fireEvent.click(screen.getByTestId('story-toggle-demo'));
      // Both remounted toggles passively announce Demo before the newer explicit Story click.
      await waitFor(() => expect(screen.getByTestId('story-toggle-demo')).toHaveAttribute('aria-pressed', 'true'));
      fireEvent.click(screen.getByTestId('story-toggle-story'));
      expect(document.querySelector('.agentcol')?.classList.contains('agentcol--story')).not.toBe(true);
      finishSwitch();
      await screen.findByTestId('story-root');
      expect(localStorage.getItem('asg.story.view')).toBe('story');
      expect(started).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true');
      await waitFor(() => expect(screen.getByTestId('story-mock-notice')).toHaveTextContent('simulated Mock run'));
    } finally { window.removeEventListener('story:started', started); }
  });
  it('a direct Mock choice cancels a queued Story re-entry before the abandoned Story response arrives', async () => {
    const switches = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => {
      if (path === '/api/mode') return new Promise((resolve) => { switches.push(() => resolve({ ok: true, json: async () => ({ source: 'mock', sessionRevision: 1 }) })); });
      return Promise.resolve({ ok: true, json: async () => path === '/api/info'
        ? { ...info, source: 'real', realAvailable: true, sessionRevision: 0 }
        : path.startsWith('/api/run-observability') ? { record: null } : {} });
    });
    const started = vi.fn();
    window.addEventListener('story:started', started);
    try {
      render(<App />);
      await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
      fireEvent.click(screen.getByTestId('story-toggle-story'));
      await waitFor(() => expect(switches).toHaveLength(1));
      window.dispatchEvent(new CustomEvent('story:view', { detail: { on: false } }));
      fireEvent.click(screen.getByTestId('mode-mock'));
      await waitFor(() => expect(switches).toHaveLength(2));
      switches[1]();
      await waitFor(() => expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true'));
      switches[0]();
      await waitFor(() => expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true'));
      await waitFor(() => expect(localStorage.getItem('asg.story.view')).toBe('demo'));
      expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
      await waitFor(() => expect(screen.queryByTestId('story-mock-notice')).not.toBeInTheDocument());
      expect(started).not.toHaveBeenCalled();
    } finally { window.removeEventListener('story:started', started); }
  });
  // The mode controls ignore a repeat of their currently selected mode until a response
  // changes it, so two opposite direct requests cannot both remain outstanding from this UI.
  it('reports a failed latest direct mode choice instead of silently discarding its error', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => Promise.resolve({ ok: path !== '/api/mode', json: async () => path === '/api/info'
      ? { ...info, source: 'real', realAvailable: true, sessionRevision: 0 }
      : path === '/api/mode' ? { message: 'Direct switch unavailable' }
        : path.startsWith('/api/run-observability') ? { record: null } : {} }));
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.click(screen.getByTestId('mode-mock'));
    await screen.findByRole('alert');
    expect(screen.getByRole('alert')).toHaveTextContent('Direct switch unavailable');
    expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true');
  });
  it('does not restore older info mode and revision after a direct switch succeeds', async () => {
    let finishInfo;
    let revision = -1;
    let renderedRevision = -1;
    vi.spyOn(AgentRunTabProbe, 'rendered').mockImplementation((props) => {
      renderedRevision = props.sessionRevision;
      return <AgentRunTab {...props} />;
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => {
      if (path === '/api/info') return new Promise((resolve) => { finishInfo = () => resolve({ ok: true, json: async () => ({ ...info, source: 'real', realAvailable: true, sessionRevision: 0 }) }); });
      if (path === '/api/chat') revision = JSON.parse(options.body).sessionRevision;
      return Promise.resolve({ ok: true, json: async () => path === '/api/mode' ? { source: 'mock', sessionRevision: 7 }
        : path === '/api/chat' ? { sessionRevision: 7, run: { id: 'fresh-mock', hops: [], question: 'simulated' } }
          : path.startsWith('/api/run-observability') ? { record: null } : {} });
    });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('mode-mock')).not.toHaveAttribute('aria-disabled', 'true'));
    fireEvent.click(screen.getByTestId('mode-mock'));
    await waitFor(() => expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true'));
    finishInfo();
    // The child's effect copies this prop into the ref used by /api/chat; wait for that exact boundary.
    await waitFor(() => expect(renderedRevision).toBe(7));
    expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByTestId('composer-input'), { target: { value: 'Verify me' } });
    fireEvent.click(screen.getByTestId('composer-send'));
    await waitFor(() => expect(revision).toBe(7));
  });

  it('an explicit Story waits for a pending direct Real choice and confirms Mock before mounting', async () => {
    let finishReal;
    let finishMock;
    const requests = [];
    const started = vi.fn();
    window.addEventListener('story:started', started);
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => {
      requests.push([path, options.body]);
      if (path === '/api/mode' && options.body.includes('real')) return new Promise((resolve) => {
        finishReal = () => resolve({ ok: true, json: async () => ({ source: 'real', sessionRevision: 1 }) });
      });
      if (path === '/api/mode') return new Promise((resolve) => {
        finishMock = () => resolve({ ok: true, json: async () => ({ source: 'mock', sessionRevision: 2 }) });
      });
      if (path === '/api/info') return Promise.resolve({ ok: true, json: async () => ({ ...info, realAvailable: true, sessionRevision: 0 }) });
      return Promise.resolve({ ok: true, json: async () => path.startsWith('/api/run-observability') ? { record: null } : {} });
    });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.click(screen.getByTestId('mode-real'));
    await waitFor(() => expect(finishReal).toBeTypeOf('function'));
    fireEvent.click(screen.getByTestId('story-toggle-story'));
    expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
    finishReal();
    await vi.waitFor(() => expect(finishMock).toBeTypeOf('function'));
    expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
    finishMock();
    await screen.findByTestId('story-root');
    await vi.waitFor(() => expect(requests.filter(([path]) => path === '/api/mode').map(([, body]) => JSON.parse(body).source)).toEqual(['real', 'mock']));
    expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('story-mock-notice')).toHaveTextContent('simulated Mock run');
    expect(started).toHaveBeenCalledTimes(1);
    window.removeEventListener('story:started', started);
  });
  it('a late Story-to-Mock response cannot overwrite a newer direct Real choice after Mock legitimately settled first', async () => {
    const switches = [];
    const requests = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((path, options = {}) => {
      requests.push([path, options.body]);
      if (path === '/api/mode') return new Promise((resolve) => { switches.push(() => resolve({ ok: true, json: async () => ({ source: options.body.includes('real') ? 'real' : 'mock', sessionRevision: 2 }) })); });
      if (path === '/api/chat') return Promise.resolve({ ok: true, json: async () => ({ sessionRevision: JSON.parse(options.body).sessionRevision, run: { id: 'direct-real-check', hops: [], question: 'simulated' } }) });
      return Promise.resolve({ ok: true, json: async () => path === '/api/info'
        ? { ...info, source: 'real', realAvailable: true, sessionRevision: 0 }
        : path.startsWith('/api/run-observability') ? { record: null } : {} });
    });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.click(screen.getByTestId('story-toggle-story'));
    await waitFor(() => expect(switches).toHaveLength(1));
    window.dispatchEvent(new CustomEvent('story:view', { detail: { on: false } }));
    fireEvent.click(screen.getByTestId('mode-mock'));
    switches[1]();
    await waitFor(() => expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.click(screen.getByTestId('mode-real'));
    switches[2]();
    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    expect(requests.filter(([path]) => path === '/api/mode')).toHaveLength(3);
    switches[0]();
    await waitFor(() => expect(localStorage.getItem('asg.story.view')).toBe('demo'));
    expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
    expect(screen.queryByTestId('story-mock-notice')).not.toBeInTheDocument();
    const chatBefore = requests.filter(([path]) => path === '/api/chat').length;
    fireEvent.change(screen.getByTestId('composer-input'), { target: { value: 'Verify me' } });
    fireEvent.click(screen.getByTestId('composer-send'));
    await waitFor(() => expect(requests.filter(([path]) => path === '/api/chat').length).toBe(chatBefore + 1));
    expect(JSON.parse(requests.filter(([path]) => path === '/api/chat').at(-1)[1]).sessionRevision).toBe(2);
  });
  it('an abandoned failed Story switch leaves no stale alert after the queued Story is canceled', async () => {
    let failSwitch;
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => {
      if (path === '/api/mode') return new Promise((resolve) => { failSwitch = () => resolve({ ok: false, json: async () => ({ message: 'stale switch unavailable' }) }); });
      return Promise.resolve({ ok: true, json: async () => path === '/api/info'
        ? { ...info, source: 'real', realAvailable: true, sessionRevision: 0 }
        : path.startsWith('/api/run-observability') ? { record: null } : {} });
    });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.click(screen.getByTestId('story-toggle-story'));
    await waitFor(() => expect(failSwitch).toBeTypeOf('function'));
    fireEvent.click(screen.getByTestId('story-toggle-demo'));
    fireEvent.click(screen.getByTestId('story-toggle-story'));
    fireEvent.click(screen.getByTestId('story-toggle-demo'));
    await waitFor(() => expect(screen.getByTestId('story-toggle-demo')).toHaveAttribute('aria-pressed', 'true'));
    failSwitch();
    await waitFor(() => expect(localStorage.getItem('asg.story.view')).toBe('demo'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
    expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true');
  });
  it('an explicit Demo choice removes the Story-only Mock notice', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => Promise.resolve({ ok: true, json: async () => path === '/api/info'
      ? { ...info, source: 'real', realAvailable: true, sessionRevision: 0 }
      : path === '/api/mode' ? { source: 'mock', sessionRevision: 1 }
        : path.startsWith('/api/run-observability') ? { record: null } : {} }));
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.click(screen.getByTestId('story-toggle-story'));
    await screen.findByTestId('story-root');
    expect(screen.getByTestId('story-mock-notice')).toHaveTextContent('simulated Mock run');
    fireEvent.click(screen.getByTestId('story-toggle-demo'));
    await waitFor(() => expect(screen.queryByTestId('story-mock-notice')).not.toBeInTheDocument());
    expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
  });
  it('a failed original switch clears a stale error before the queued Story confirms Mock itself', async () => {
    let failSwitch;
    let confirmSecondSwitch;
    const modeRequests = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => {
      if (path === '/api/mode') {
        modeRequests.push(path);
        if (modeRequests.length === 1) return new Promise((resolve) => { failSwitch = () => resolve({ ok: false, json: async () => ({ message: 'switch unavailable' }) }); });
        return new Promise((resolve) => { confirmSecondSwitch = () => resolve({ ok: true, json: async () => ({ source: 'mock', sessionRevision: 1 }) }); });
      }
      return Promise.resolve({ ok: true, json: async () => path === '/api/info'
        ? { ...info, source: 'real', realAvailable: true, sessionRevision: 0 }
        : path.startsWith('/api/run-observability') ? { record: null } : {} });
    });
    const started = vi.fn();
    window.addEventListener('story:started', started);
    try {
      render(<App />);
      await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
      fireEvent.click(screen.getByTestId('story-toggle-story'));
      await waitFor(() => expect(failSwitch).toBeTypeOf('function'));
      fireEvent.click(screen.getByTestId('story-toggle-demo'));
      fireEvent.click(screen.getByTestId('story-toggle-story'));
      failSwitch();
      await waitFor(() => expect(modeRequests).toHaveLength(2));
      expect(screen.queryByTestId('story-root')).not.toBeInTheDocument();
      confirmSecondSwitch();
      await screen.findByTestId('story-root');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByTestId('story-mock-notice')).toHaveTextContent('simulated Mock run');
      expect(started).toHaveBeenCalledTimes(1);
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
      fireEvent.click(screen.getByTestId('story-toggle-story'));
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

  it('keeps Story controls synchronized after its phone sheet choice', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((path) => Promise.resolve({ ok: true, json: async () => path === '/api/info' ? info : path === '/api/rules' ? { selectedSet: 'draft', sets } : {} }));
    localStorage.setItem('asg-mode-seen-mock', '1');
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('menu-button')).toHaveAttribute('aria-expanded', 'false'));
    fireEvent.click(screen.getByTestId('menu-button'));
    const sheet = screen.getByTestId('menu-sheet');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Story', exact: true }));
    await screen.findByTestId('story-root');
    fireEvent.click(screen.getByRole('button', { name: 'Story advance' }));
    expect(screen.getByTestId('story-toggle-story')).toHaveAttribute('aria-pressed', 'true');
    expect(within(screen.getByTestId('sheet-story-toggle')).getByRole('button', { name: 'Story' })).toHaveAttribute('aria-pressed', 'true');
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
