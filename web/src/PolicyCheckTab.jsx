import { useEffect, useRef, useState } from 'react';
import { get, post, put } from './api.js';
import Json from './components/JsonPane.jsx';

function Conditions({ when = {} }) { return <code>{Object.entries(when).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join(' · ') || 'Every call of this tool'}</code>; }
function RuleSet({ id, data, selected, onSelect, onToggle }) {
  return <section className="rule-group"><h3>{data.label}</h3>{data.rules.map((rule, index) => <article className={`rule-card ${rule.enabled === false ? 'rule-off' : ''}`} key={`${rule.id}-${index}`}><label><input type="checkbox" checked={rule.enabled !== false} onChange={() => onToggle(id, index)} /><strong>{rule.id}</strong></label><span className="chip" data-tone={rule.effect === 'permit' ? 'ok' : rule.effect === 'hold' ? 'wait' : 'deny'}>{rule.effect}</span><p>{rule.tool}</p><Conditions when={rule.when} />{selected && <button type="button" className="quiet" onClick={() => onToggle(id, index)}>Switch {rule.enabled === false ? 'on' : 'off'}</button>}</article>)}</section>;
}
export default function PolicyCheckTab({ onReplay, resetKey = 0, onSessionRevision }) {
  const [catalog, setCatalog] = useState(null);
  const [revision, setRevision] = useState(null);
  const catalogRef = useRef(null); catalogRef.current = catalog;
  const revisionRef = useRef(null); revisionRef.current = revision;
  const [selected, setSelected] = useState('draft');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [threshold, setThreshold] = useState(500);
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const invalidate = () => { generation.current += 1; setBusy(false); setResult(null); return generation.current; };
  const load = async (keepNotice = false) => { const current = invalidate(); const r = await get('/api/rules'); if (current !== generation.current) return; if (r.ok) { setCatalog(r.data.sets); setRevision(r.data.revision); setSelected(r.data.selectedSet); setResult(null); onSessionRevision?.(r.data.sessionRevision); if (!keepNotice) setError(''); } else { setResult(null); setError(r.data.message); } };
  useEffect(() => { load(); return () => { generation.current += 1; }; }, [resetKey]);
  const select = async (id) => { setError(''); if (catalogRef.current !== catalog || revisionRef.current !== revision) { setError('Review the current policy before another edit.'); return; } const current = invalidate(); const r = await put('/api/rules', { selectedSet: id, revision: revisionRef.current }); if (current !== generation.current) return; if (r.ok) { setCatalog(r.data.sets); setRevision(r.data.revision); setSelected(id); setResult(null); onSessionRevision?.(r.data.sessionRevision); } else setError(r.data.message); if (!r.ok && r.data.error === 'stale_rules') load(true); };
  const toggle = async (id, index) => {
    setError('');
    if (catalogRef.current !== catalog || revisionRef.current !== revision) { setError('Review the current policy before another edit.'); return; }
    const current = invalidate();
    const next = structuredClone(catalog); const rule = next[id].rules[index]; rule.enabled = rule.enabled === false;
    const r = await put('/api/rules', { rules: next, revision: revisionRef.current });
    if (current !== generation.current) return;
    if (r.ok) { setCatalog(r.data.sets); setRevision(r.data.revision); setResult(null); onSessionRevision?.(r.data.sessionRevision); } else setError(r.data.message);
    if (!r.ok && r.data.error === 'stale_rules') load(true);
  };
  const check = async () => {
    const current = generation.current + 1; generation.current = current;
    setBusy(true); setError(''); setResult(null);
    const active = catalog[selected].rules.filter((rule) => rule.enabled !== false);
    const r = await post('/api/check', { set: selected, rules: active });
    if (current !== generation.current) return;
    if (r.ok) setResult({ ...r.data, replaySet: selected, replayPack: r.data.pack, replayRules: active }); else setError(r.data.message);
    setBusy(false);
  };
  const thresholdChanged = async (event) => {
    event.preventDefault(); setError('');
    if (catalogRef.current !== catalog || revisionRef.current !== revision) { setError('Review the current policy before another edit.'); return; }
    const current = invalidate();
    const next = structuredClone(catalog);
    for (const set of Object.values(next)) for (const rule of set.rules) if (rule.id === 'p2-session-refund') rule.when['session.refund_total_above'] = Number(threshold);
    const r = await put('/api/rules', { rules: next, revision: revisionRef.current });
    if (current !== generation.current) return;
    if (r.ok) { setCatalog(r.data.sets); setRevision(r.data.revision); setResult(null); onSessionRevision?.(r.data.sessionRevision); } else setError(r.data.message);
    if (!r.ok && r.data.error === 'stale_rules') load(true);
  };
  return <section className="page-section" aria-labelledby="policy-title"><div className="section-intro"><p className="kicker">The lab’s own small rule language — not Cedar</p><h2 id="policy-title">Check the whole declared model</h2><p>Inspect one seeded rule set, switch individual rules off, or adjust the session-refund threshold. The checker enumerates feasible requests from every declared dimension; it never claims formal automated reasoning.</p></div>
    <div className="policy-toolbar"><div className="seg" role="group" aria-label="Rule set">{['draft', 'fixed'].map((id) => <button type="button" key={id} aria-pressed={selected === id} onClick={() => select(id)}>{id === 'draft' ? 'Draft — seeded defects' : 'Fixed — clean set'}</button>)}</div><button className="primary" type="button" onClick={check} disabled={!catalog || revision === null || busy || catalogRef.current !== catalog || revisionRef.current !== revision}>{busy ? 'Checking…' : 'Check'}</button></div>
    <form className="threshold-form" onSubmit={thresholdChanged}><label htmlFor="refund-threshold">Session refund threshold ($0–$500)</label><input id="refund-threshold" type="number" min="0" max="500" value={threshold} onChange={(event) => setThreshold(event.target.value)} /><button type="submit">Apply threshold</button></form>
    {error && <div role="alert" className="notice" data-tone="error"><p className="notice__body">{error}</p></div>}
    {catalog && <div className="rule-list"><RuleSet id={selected} data={catalog[selected]} selected onToggle={toggle} /></div>}
    {result && <section className="check-result" aria-live="polite"><h2>Checked {result.checked} of {result.total} requests</h2><p className="honesty-line">{result.honesty}</p><dl className="finding-summary"><div><dt>Conflicts</dt><dd>{result.conflicts.length}</dd></div><div><dt>Shadowed rules</dt><dd>{result.shadowed.length}</dd></div><div><dt>Unreachable rules</dt><dd>{result.unreachable.length}</dd></div><div><dt>Gaps</dt><dd>{result.gaps.length}</dd></div><div><dt>Protected guard overlaps</dt><dd>{result.guardedOverlaps?.length || 0}</dd></div></dl>
      <div className="findings"><article><h3>Conflicts and gaps</h3>{result.conflicts.length === 0 && result.gaps.length === 0 ? <p>None. A protected external-email permit with the P1 forbid is reported separately, not treated as a defect.</p> : <><p>{result.conflicts.length} permit/forbid conflict(s), {result.gaps.length} default-deny gap(s).</p><Json value={{ conflict: result.conflicts[0] || null, gap: result.gaps[0] || null }} /></>}</article><article><h3>Rule coverage</h3><p>Shadowed: {result.shadowed.join(', ') || 'none'}</p><p>Unreachable: {result.unreachable.join(', ') || 'none'}</p></article></div>
      <div className="property-grid">{Object.entries(result.properties).map(([id, property]) => <article className="property-card" key={id}><h3>{id}: {property.holds ? 'holds' : 'violated or unestablished'}</h3><p>{{ P1: 'No external email after a PII read.', P2: 'A refund total above the ceiling needs a deny or hold.', P3: 'A cancelled-flight refund needs earlier verification.' }[id]}</p>{property.counterexample && <><p>Counterexample outcome: <strong>{property.counterexample.outcome}</strong>{property.counterexample.defaultDenied ? ' (default deny)' : ''}.</p><button type="button" onClick={() => onReplay({ ...property.counterexample, set: result.replaySet, pack: result.replayPack, rules: result.replayRules, property: id, counterexampleOutcome: property.counterexample.outcome, counterexampleMatches: property.counterexample.matches, defaultDenied: property.counterexample.defaultDenied })}>Replay counterexample</button></>}</article>)}</div>
    </section>}
  </section>;
}
