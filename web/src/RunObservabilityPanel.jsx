import { useEffect, useState } from 'react';
import { get } from './api.js';
import RunObservability from './run-observability/RunObservability.jsx';

export const RUN_OBS_STREAMS = [
  { product: 'Agent session guard lab server', lives: 'the local server’s stdout: one timestamped line per mock decision, with no token', streams: 'nothing in this local build; a separately configured container log collector could ship stdout' },
  { product: 'PingOne Authorize, Privilege and PingFederate', lives: 'not read by this lab; no log reader is configured', streams: 'nothing from this lab; Real rows are locally received API responses, not product logs' },
];

export default function RunObservabilityPanel({ runId, source = 'mock', resetKey = 0 }) {
  const [state, setState] = useState({ record: null, chatOnly: false });
  useEffect(() => {
    let current = true;
    setState({ record: null, chatOnly: false });
    if (runId) get(`/api/run-observability?runId=${encodeURIComponent(runId)}&kind=${source}`).then((response) => {
      if (!current) return;
      if (response.ok) {
        // A chat-only Real workspace has no Real record by design (the chat stays simulated in
        // both modes); the server names that instead of an error, and the note below replaces
        // the shared panel's body so "no rows" is not drawn as a collection failure.
        const chatOnly = Boolean(response.data.chatOnly) && !response.data.record;
        setState({ record: response.data.record, chatOnly });
      }
      else { setState({ record: { error: response.data.error || 'unreachable', message: response.data.message }, chatOnly: false }); console.error('run-observability failed', response.status, response.data.error || 'unreachable'); }
    });
    return () => { current = false; };
  }, [runId, source, resetKey]);
  // The shared panel resets itself by the redacted display id; use the app-owned run id only for that React key.
  const { record, chatOnly } = state;
  return <>
    {!chatOnly && <RunObservability key={record?.correlation?.runId || runId || 'empty'} record={record} source={source} streams={RUN_OBS_STREAMS} />}
    {chatOnly && <p className="ro-muted" data-testid="run-obs-chat-note">
      The chat and its session-aware evaluator remain simulated in Real, so their evidence is Mock, not this mode's log. The Real measurement's own layers are on the Measured tab.
    </p>}
  </>;
}
