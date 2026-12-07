import { useEffect, useMemo, useRef, useState } from 'react';
import { get, post } from './api.js';
import Json from './components/JsonPane.jsx';
import EvidenceColumn from './agent-run/EvidenceColumn.jsx';
import { realRunEvidence } from './realEvidence.js';
import './gateway-trace/gateway-trace.css';
import RunObservabilityPanel from './RunObservabilityPanel.jsx';
import graph from './diagram-data.js';

function ToolResult({ sequence, result, first }) {
  if (!result) return <p>Sequence {sequence} did not reach its second tool. The comparison is incomplete.</p>;
  return <dl className="measured-facts">
    <div><dt>Second tool</dt><dd>{result.tool}</dd></div>
    <div><dt>Door HTTP status</dt><dd>{result.status ?? 'not received'}</dd></div>
    <div><dt>Observed verdict</dt><dd>{result.verdict || 'incomplete'}</dd></div>
    {sequence === 'B' && first && <div><dt>Earlier read-only tool</dt><dd>{first.tool}: {first.status ?? 'not received'} ({first.verdict || 'incomplete'})</dd></div>}
  </dl>;
}
export default function MeasuredTab({ source = 'mock', resetKey = 0 }) {
  const [run, setRun] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [measurementKey, setMeasurementKey] = useState('');
  const [evidence, setEvidence] = useState('sequence');
  const [selectedHop, setSelectedHop] = useState(null);
  const generation = useRef(0);
  useEffect(() => {
    const current = ++generation.current;
    setRun(null); setError(''); setMeasurementKey(''); setSelectedHop(null); setEvidence('sequence');
    if (source === 'real') get('/api/run').then((response) => {
      if (current !== generation.current) return;
      if (response.ok && response.data.measured) { setRun(response.data); setMeasurementKey(response.data.id); setError(''); }
      else if (response.data.run) { setRun(response.data.run); setMeasurementKey(response.data.run.id); setError(response.data.message || response.data.run.error?.message || ''); }
      else if ([404, 502].includes(response.status)) setError(response.data.message);
      else if (!response.ok) setError(response.data.message || 'The saved comparison could not be loaded.');
    });
    return () => { generation.current += 1; };
  }, [source, resetKey]);
  const measure = async () => {
    const current = generation.current;
    setBusy(true); setError(''); setRun(null);
    setMeasurementKey('');
    const response = await post('/api/run', {});
    if (current !== generation.current) return;
    if (response.data.measured) { setRun(response.data); setMeasurementKey(response.data.id); }
    else if (response.data.run) { setRun(response.data.run); setMeasurementKey(response.data.run.id); }
    setError(response.data.message || '');
    setBusy(false);
  };
  const measured = run?.measured;
  const realHops = useMemo(() => realRunEvidence(run), [run]);
  return <section className="page-section" aria-labelledby="measured-title"><div className="section-intro"><p className="kicker">Per-call measured · Real only</p><h2 id="measured-title">With and without an earlier call</h2><p>Real makes two fresh-token sequences on an existing Privilege door: the second read-only tool alone, then the first tool followed by the second. It reports the door’s observed statuses. It never claims “Privilege cannot”.</p><p><strong>The chat and its session-aware evaluator remain simulated in both modes.</strong> No new Privilege objects are created and no approval push is sent.</p></div>
    {source !== 'real' ? <div className="card"><h3>No Real measurement in Mock</h3><p>Select Real with valid owner settings before making this comparison. The existing door and two read-only tools are configured outside this lab; this lab creates no objects.</p></div> : <>
      <div className="measured-actions"><button className="primary" type="button" onClick={measure} disabled={busy}>{busy ? 'Measuring…' : run ? 'Run comparison again' : 'Run comparison'}</button><span className="chip" data-tone="ok">read-only tools</span></div>
      {error && <div className="notice" data-tone="error" role="alert"><p className="notice__body">{error}</p></div>}
      {run && <><div className="honesty-line">{run.complete ? `Both sequences completed. ${measured.sameVerdict ? 'Same verdict with and without the earlier call, observed in this run.' : 'Different verdicts, observed in this run.'}` : 'Comparison incomplete: no same-verdict conclusion is available. Failures below are not policy verdicts unless explicitly labelled.'}</div>
        <div className="measured-grid"><article className="card"><h3>A · Second tool alone</h3><ToolResult sequence="A" result={measured.a} /></article><article className="card"><h3>B · First then second tool</h3><ToolResult sequence="B" result={measured.b} first={run.sequences?.B?.find((hop) => hop.kind === 'tool' && hop.tool === 'first')} /></article></div>
        <section className="measured-evidence" data-testid="real-evidence">
          <p className="small-copy">Five views of the redacted calls above. Selecting a view or hop makes no new request. Tokens are never returned by the Real engine, so no decoded claims are available.</p>
          <EvidenceColumn
            view={evidence} onView={setEvidence} defaultView="sequence" views={['sequence', 'reel', 'topology', 'tokens', 'flow']}
            tokenKinds={{ grant: 'Fresh access token (server redacted)', 'actor-token': 'Fresh access token (server redacted)' }}
            hops={realHops} shown={realHops} graph={graph} runKey={run.id}
            selected={selectedHop} onSelect={setSelectedHop} onCloseDetail={() => setSelectedHop(null)}
            started working={false} decision={null} JsonView={Json} flowControls={false} active real
          />
        </section>
        <details className="run-details" data-testid="real-record-details"><summary>Real request and response evidence (secrets redacted)</summary><p>Fresh token grants and read-only door calls observed by this run. These are this run’s records, not a tenant log export.</p><Json value={run.hops} /></details>
      </>}
    </>}
    <div data-testid="measured-details"><RunObservabilityPanel runId={source === 'real' ? measurementKey : ''} source={source} resetKey={resetKey} /></div>
  </section>;
}
