import { useEffect, useState } from 'react';
import { get } from './api.js';
import RunObservability from './run-observability/RunObservability.jsx';

export const RUN_OBS_STREAMS = [
  { product: 'Agent session guard lab server', lives: 'the local server’s stdout: one timestamped line per mock decision, with no token', streams: 'nothing in this local build; a separately configured container log collector could ship stdout' },
  { product: 'PingOne Authorize, Privilege and PingFederate', lives: 'not read by this lab; no log reader is configured', streams: 'nothing from this lab; Real rows are locally received API responses, not product logs' },
];

export default function RunObservabilityPanel({ runId, source = 'mock', resetKey = 0 }) {
  const [record, setRecord] = useState(null);
  useEffect(() => {
    let current = true;
    setRecord(null);
    if (runId) get(`/api/run-observability?runId=${encodeURIComponent(runId)}&kind=${source}`).then((response) => {
      if (!current) return;
      if (response.ok) setRecord(response.data.record || { error: 'no_matching_run', message: response.data.message || 'No matching run was found.' });
      else { setRecord({ error: response.data.error || 'unreachable', message: response.data.message }); console.error('run-observability failed', response.status, response.data.error || 'unreachable'); }
    });
    return () => { current = false; };
  }, [runId, source, resetKey]);
  // The shared panel resets itself by the redacted display id; use the app-owned run id only for that React key.
  return <RunObservability key={record?.correlation?.runId || runId || 'empty'} record={record} source={source} streams={RUN_OBS_STREAMS} />;
}
