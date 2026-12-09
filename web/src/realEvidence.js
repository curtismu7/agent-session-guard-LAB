// Presentational projection of the server's redacted Real result. These hops never fetch or run a tool.
const TOOL = { first: 'Earlier read-only tool', second: 'Second read-only tool' };
// Shared evidence views recognize ok/deny/error, not the server's more specific Real verdicts.
const sharedVerdict = (verdict) => verdict === 'allowed' || verdict === 'granted' ? 'ok' : verdict === 'refused' ? 'deny' : 'error';
export function realRunEvidence(run) {
  return (run?.hops || []).map((record, n) => {
    const reached = !record.failure && record.status !== null;
    return {
      id: record.id, n: n + 1,
      // A refused or unavailable grant is an identity check, not an issued token.
      kind: record.kind === 'grant' ? (record.verdict === 'granted' && record.completed ? 'actor-token' : 'identity-check') : 'gateway-check',
      from: record.kind === 'grant' ? 'bff' : 'agent', to: record.kind === 'grant' ? 'idp' : 'gateway',
      title: !reached ? `${record.kind === 'grant' ? 'Identity provider' : 'Gateway'} not reached · sequence ${record.sequence}`
        : record.kind === 'grant' && record.completed && record.verdict === 'granted' ? `Fresh token grant · sequence ${record.sequence}`
          : record.kind === 'grant' ? `Token grant ${record.verdict === 'refused' ? 'refused' : 'unavailable'} · sequence ${record.sequence}`
            : `${TOOL[record.tool] || 'Read-only tool'} · sequence ${record.sequence}`,
      source: reached ? 'real' : 'not-run', mock: false, completed: record.completed,
      verdict: sharedVerdict(record.verdict), reason: record.failure || record.response?.upstreamMessage || record.kindLabel,
      request: record.request, response: record.response || { failure: record.failure }, traceparent: record.traceparent,
      claimDiff: null, reads: record.kind === 'tool' ? [{ resource: record.request?.body?.params?.name, action: 'read', result: record.verdict }] : [], rights: [],
    };
  });
}
