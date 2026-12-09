import { describe, expect, it } from 'vitest';
import { realRunEvidence } from './realEvidence.js';

const record = (overrides = {}) => ({ id: 'r1', sequence: 'A', kind: 'tool', tool: 'second', verdict: 'allowed', completed: true, request: { body: { params: { name: 'CountTool' } } }, response: {}, ...overrides });

describe('Real evidence presentation', () => {
  it('maps only a successful tool call to ok', () => {
    expect(realRunEvidence({ hops: [record()] })[0].verdict).toBe('ok');
    expect(realRunEvidence({ hops: [record({ verdict: 'refused' })] })[0].verdict).toBe('deny');
    expect(realRunEvidence({ hops: [record({ verdict: 'error', completed: false })] })[0].verdict).toBe('error');
  });
  it('maps a successful grant to ok without losing its token identity', () => {
    expect(realRunEvidence({ hops: [record({ kind: 'grant', tool: 'token', verdict: 'granted' })] })[0]).toMatchObject({ kind: 'actor-token', verdict: 'ok' });
  });
  it('does not list a refused or failed grant as an issued token', () => {
    for (const grant of [record({ kind: 'grant', tool: 'token', verdict: 'refused' }), record({ kind: 'grant', tool: 'token', verdict: 'error', completed: false })]) {
      const hop = realRunEvidence({ hops: [grant] })[0];
      expect(hop.kind).toBe('identity-check');
      expect(hop.title).not.toContain('Fresh token grant');
      expect(hop.title).toBe(grant.verdict === 'refused' ? 'Token grant refused · sequence A' : 'Token grant unavailable · sequence A');
    }
  });
  it('shows a connection failure as not reached, without claiming the upstream actor answered', () => {
    for (const kind of ['grant', 'tool']) {
      const hop = realRunEvidence({ hops: [record({ kind, verdict: 'error', completed: false, failure: 'connection refused', status: null, response: undefined })] })[0];
      expect(hop).toMatchObject({ verdict: 'error', source: 'not-run' });
      expect(hop.title).toContain('not reached');
      expect(hop.reason).toContain('connection refused');
    }
  });
});
