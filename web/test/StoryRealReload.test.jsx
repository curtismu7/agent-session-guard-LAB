import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../src/App.jsx';

vi.mock('../src/StoryRoot.jsx', () => ({ default: () => <div data-testid="story-running">Story running</div> }));

const info = { source: 'mock', realAvailable: true, packs: ['airlines', 'finance', 'health', 'retail'], chips: [], allPrompts: [], ceiling: 500 };
function reply(data, ok = true) { return { ok, json: async () => data }; }
function json(path, options) {
  if (path === '/api/info') return { ...info };
  if (path === '/api/story') return { steps: [] };
  if (path === '/api/mode') return { source: JSON.parse(options.body).source, sessionRevision: 1 };
  if (path === '/api/session/new') return { session: {}, sessionRevision: 2 };
  if (options.method === 'POST') return { source: 'mock', sessionRevision: 0, session: {} };
  return {};
}
afterEach(() => localStorage.clear());

it('a saved Story on Real switches to Mock before rendering Story on reload', async () => {
  localStorage.setItem('asg.story.view', 'story');
  const fetchMock = vi.spyOn(globalThis, 'fetch');
  let finishSwitch;
  fetchMock.mockImplementation((path, options) => {
    if (path === '/api/mode') return new Promise((resolve) => { finishSwitch = () => resolve(reply(json(path, options))); });
    return Promise.resolve(reply(path === '/api/info' ? { ...json(path, options || {}), source: 'real' } : json(path, options || {})));
  });
  render(<App />);
  expect(screen.queryByTestId('story-running')).toBeNull();
  await waitFor(() => expect(typeof finishSwitch).toBe('function'));
  expect(screen.queryByTestId('story-running')).toBeNull();
  expect(screen.getByTestId('story-restoring')).toBeInTheDocument();
  expect(document.getElementById('main')).toHaveAttribute('inert');
  expect(screen.queryByTestId('agent-run')).toBeNull();
  expect(fetchMock.mock.calls.filter(([path]) => path === '/api/session/new')).toHaveLength(0);
  expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-disabled', 'true');
  await act(async () => finishSwitch());
  expect(fetchMock).toHaveBeenCalledWith('/api/mode', expect.objectContaining({ method: 'POST', body: JSON.stringify({ source: 'mock' }) }));
  expect(await screen.findByTestId('story-running')).toBeInTheDocument();
  expect(screen.getByTestId('story-mock-notice')).toHaveTextContent(/simulated Mock run/);
  await waitFor(() => expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true'));
  expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(screen.getAllByTestId('mode-real-mobile')[0]);
  expect(fetchMock.mock.calls.filter(([path]) => path === '/api/mode')).toHaveLength(1);
});

it('a saved Story on Mock makes no mode-switch POST', async () => {
  localStorage.setItem('asg.story.view', 'story');
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((path, options) => Promise.resolve(reply(json(path, options || {}))));
  render(<App />);
  await screen.findByTestId('story-running');
  await screen.findByTestId('mode-mock');
  expect(fetchMock.mock.calls.filter(([path]) => path === '/api/mode')).toHaveLength(0);
});

it('cancelling Story keeps Demo in the completed Mock session without starting Story again', async () => {
  localStorage.setItem('asg.story.view', 'story');
  let finishSwitch;
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((path, options) => path === '/api/mode'
    ? new Promise((resolve) => { finishSwitch = () => resolve(reply(json(path, options))); })
    : Promise.resolve(reply(path === '/api/info' ? { ...info, source: 'real' } : json(path, options || {}))));
  render(<App />);
  await waitFor(() => expect(typeof finishSwitch).toBe('function'));
  expect(document.getElementById('main')).toHaveAttribute('inert');
  fireEvent.click(screen.getAllByTestId('story-toggle-demo')[0]);
  await act(async () => finishSwitch());
  await waitFor(() => expect(screen.queryByTestId('story-restoring')).toBeNull());
  expect(screen.queryByTestId('story-running')).toBeNull();
  expect(screen.queryByTestId('story-mock-notice')).toBeNull();
  expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByTestId('mode-real')).not.toHaveAttribute('aria-disabled', 'true');
  expect(localStorage.getItem('asg.story.view')).toBe('demo');
  expect(fetchMock.mock.calls.filter(([path]) => path === '/api/mode')).toHaveLength(1);
  expect(fetchMock.mock.calls.filter(([path]) => path === '/api/reset')).toHaveLength(0);
});

it('unmount discards a pending restore and its storage writes', async () => {
  localStorage.setItem('asg.story.view', 'story');
  let finishSwitch;
  vi.spyOn(globalThis, 'fetch').mockImplementation((path, options) => path === '/api/mode'
    ? new Promise((resolve) => { finishSwitch = () => resolve(reply(json(path, options))); })
    : Promise.resolve(reply(path === '/api/info' ? { ...info, source: 'real' } : json(path, options || {}))));
  function Shell() { const [on, setOn] = useState(true); return <>{on && <App />}<button type="button" onClick={() => setOn(false)}>Leave</button></>; }
  render(<Shell />);
  await waitFor(() => expect(typeof finishSwitch).toBe('function'));
  fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
  await act(async () => finishSwitch());
  expect(screen.queryByTestId('story-running')).toBeNull();
  expect(localStorage.getItem('asg.story.view')).toBe('story');
});

it('a failed switch restores Demo without claiming Mock', async () => {
  localStorage.setItem('asg.story.view', 'story');
  vi.spyOn(globalThis, 'fetch').mockImplementation((path, options) => Promise.resolve(
    path === '/api/info' ? reply({ ...info, source: 'real' })
      : path === '/api/mode' ? reply({ message: 'Mock is unavailable' }, false)
        : reply(json(path, options || {})),
  ));
  render(<App />);
  await waitFor(() => expect(localStorage.getItem('asg.story.view')).toBe('demo'));
  await screen.findByTestId('mode-real');
  expect(screen.queryByTestId('story-running')).toBeNull();
  expect(screen.queryByTestId('story-mock-notice')).toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent('Mock is unavailable');
});
