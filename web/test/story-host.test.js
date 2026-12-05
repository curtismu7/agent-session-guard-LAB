import { describe, expect, it, vi } from 'vitest';
import { buildSteps, createHost } from '../src/storyWiring.js';

describe('Story evidence targets', () => {
  it('requires an explicit browser context instead of silently swallowing its events', () => {
    expect(() => createHost()).toThrow('browser window and document');
    expect(() => createHost(window, document, {}, () => {})).toThrow('browser window and document');
  });
  it('waits for the held approval and completed policy result without restarting the check', () => {
    const steps = Object.fromEntries(buildSteps().map((step) => [step.key, step]));
    expect(steps.hold_result).toMatchObject({ trigger: 'frame', target: '[data-testid="beat"]' });
    for (const key of ['per_call_result', 'session_result', 'hold_result']) expect(steps[key]).toMatchObject({ trigger: 'frame', frameTimeoutMs: 15000 });
    expect(steps.policy_result).toMatchObject({ trigger: 'frame', target: '.check-result', frameTimeoutMs: 15000 });
    expect(steps.policy_result.before).toBeUndefined();
  });
});


describe('Story responsive controls', () => {
  it('resolves the visible repeated control instead of an earlier hidden one', () => {
    const hidden = document.createElement('button');
    const shown = document.createElement('button');
    hidden.dataset.testid = 'composer-send'; shown.dataset.testid = 'composer-send';
    hidden.getClientRects = () => [{ width: 0, height: 0 }]; shown.getClientRects = () => [{ width: 10, height: 10 }];
    document.body.append(hidden, shown);
    const host = createHost({ win: window, doc: document });
    expect(host.query('[data-testid="composer-send"]')).toBe(shown);
    host.dispose(); hidden.remove(); shown.remove();
  });
  it('uses the visible Send button for automatic playback', () => {
    const hidden = document.createElement('button');
    const shown = document.createElement('button');
    hidden.dataset.testid = 'composer-send'; shown.dataset.testid = 'composer-send';
    hidden.getClientRects = () => [{ width: 0, height: 0 }]; shown.getClientRects = () => [{ width: 10, height: 10 }];
    const pressed = vi.fn(); shown.addEventListener('click', pressed);
    document.body.append(hidden, shown);
    const host = createHost({ win: window, doc: document });
    host.send({ prompt: { press: '[data-testid="composer-send"]' } });
    expect(pressed).toHaveBeenCalledOnce();
    host.dispose(); hidden.remove(); shown.remove();
  });
});


describe('Story run outcome', () => {
  it('treats an absent or scrolled-off header as an ordinary zero offset', () => {
    const header = document.createElement('header'); document.body.append(header);
    const host = createHost({ win: window, doc: document });
    expect(Number.isFinite(Number(host.headerBottom()))).toBe(true);
    expect(host.headerBottom()).toBe(0);
    header.getBoundingClientRect = () => ({ bottom: -100 });
    expect(host.headerBottom()).toBe(0);
    header.remove();
    expect(host.headerBottom()).toBe(0);
    host.dispose();
  });
  it('stops after a failed run and lets a successful run continue', async () => {
    const host = createHost({ win: window, doc: document, go: () => {} });
    const marker = host.mark();
    const waiting = host.waitForRun(marker, 500);
    window.dispatchEvent(new Event('asg:run-start'));
    window.dispatchEvent(new CustomEvent('asg:run-end', { detail: { ok: false, reason: 'unreachable' } }));
    await expect(waiting).resolves.toMatchObject({ ok: false });
    const next = host.waitForRun(host.mark(), 500);
    window.dispatchEvent(new CustomEvent('asg:run-end', { detail: { ok: true } }));
    await expect(next).resolves.toEqual({ ok: true });
    host.dispose();
  });
  it('notifies live-proof observers on reset so stale counters are removed', () => {
    const host = createHost({ win: window, doc: document, hops: () => [] });
    let notified = 0;
    const off = host.onRun(() => { notified += 1; });
    window.dispatchEvent(new Event('asg:reset'));
    expect(notified).toBe(1);
    off(); host.dispose();
  });
  it('does not mistake a reset for a finished successful run', async () => {
    const host = createHost({ win: window, doc: document, go: () => {} });
    const marker = host.mark();
    window.dispatchEvent(new Event('asg:reset'));
    await expect(host.waitForRun(marker, 10)).resolves.toEqual({ ok: false, reason: 'The page was reset.' });
    host.dispose();
  });
});
