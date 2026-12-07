// Presentational projection of the server's redacted Real result. These hops never fetch or run a tool.
const TOOL = { first: 'Earlier read-only tool', second: 'Second read-only tool' };
export function realRunEvidence(run) {
  return (run?.hops || []).map((record, n) => ({
    id: record.id, n: n + 1, kind: record.kind === 'grant' ? 'actor-token' : 'gateway-check',
    from: record.kind === 'grant' ? 'bff' : 'agent', to: record.kind === 'grant' ? 'idp' : 'gateway',
    title: record.kind === 'grant' ? `Fresh token grant · sequence ${record.sequence}` : `${TOOL[record.tool] || 'Read-only tool'} · sequence ${record.sequence}`,
    source: 'real', mock: false, completed: record.completed,
    verdict: record.verdict || 'error', reason: record.failure || record.response?.upstreamMessage || record.kindLabel,
    request: record.request, response: record.response || { failure: record.failure }, traceparent: record.traceparent,
    claimDiff: null, reads: record.kind === 'tool' ? [{ resource: record.request?.body?.params?.name, action: 'read', result: record.verdict }] : [], rights: [],
  }));
}
