import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import TopMenu, { applyFontSize } from './top-menu/TopMenu.jsx';
import ModeModal from './mode-modal/ModeModal.jsx';
import StoryToggle, { readView, storyKey } from './story/StoryToggle.jsx';
import HelpDialog from './help-dialog/HelpDialog.jsx';
import TalkTrackDialog from './talk-track/TalkTrackDialog.jsx';
import AgentRunTab from './AgentRunTab.jsx';
import PolicyCheckTab from './PolicyCheckTab.jsx';
import MeasuredTab from './MeasuredTab.jsx';
import { HELP_SECTIONS, TALK_TRACK } from './helpContent.js';
import { get, post } from './api.js';
const StoryRoot = lazy(() => import('./StoryRoot.jsx'));
const SECTIONS = ['agent', 'policy', 'measured', 'guide'];
export default function App() {
  const [info, setInfo] = useState(null);
  const [source, setSource] = useState(null);
  const [pack, setPack] = useState('airlines');
  const [evaluator, setEvaluator] = useState('per_call');
  const [section, setSection] = useState(() => SECTIONS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'agent');
  const [resetKey, setResetKey] = useState(0);
  const [theme, setTheme] = useState(() => localStorage.getItem('asg-theme') || 'auto');
  const [fontSize, setFontSize] = useState('M');
  const [presenter, setPresenter] = useState(false);
  const [help, setHelp] = useState(false);
  const [talk, setTalk] = useState(false);
  const [error, setError] = useState('');
  const [replay, setReplay] = useState(null);
  const [sessionRevision, setSessionRevision] = useState(0);
  const [storyOn, setStoryOn] = useState(() => readView('asg') === 'story');
  const [storyKeyValue, setStoryKeyValue] = useState(0);
  const [runHops, setRunHops] = useState([]);
  const onReplayDone = useCallback(() => setReplay(null), []);
  const startReplay = useCallback((counterexample) => { setEvaluator('session'); setReplay(counterexample); go('agent'); }, []);
  const storyActive = useRef(storyOn);
  const storyStarting = useRef(false);
  const storyMounted = useRef(true);
  const [storyRestoring, setStoryRestoring] = useState(false);
  const [storyNotice, setStoryNotice] = useState('');
  const enterStory = useRef(() => {});
  const load = async () => { const r = await get('/api/info'); if (r.ok) { setInfo(r.data); setSource(r.data.source); setSessionRevision(r.data.sessionRevision || 0); } else setError(r.data.message); };
  useEffect(() => { load(); }, []);
  useEffect(() => { if (theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme; localStorage.setItem('asg-theme', theme); }, [theme]);
  useEffect(() => { applyFontSize(fontSize); }, [fontSize]);
  useEffect(() => { const key = (event) => { if (event.altKey && event.key.toLowerCase() === 'p') setPresenter((old) => !old); if (event.key === 'Escape') setPresenter(false); }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, []);
  const go = (id) => { setSection(id); history.replaceState(null, '', `#${id}`); };
  const goFromMenu = (id) => {
    go(id);
    // Shared TopMenu reacts to this app-owned request without changing its pinned bytes.
    const menu = document.querySelector('[data-testid="menu-button"]');
    if (menu?.getAttribute('aria-expanded') === 'true') menu.click();
  };
  const mode = async (value) => { const r = await post('/api/mode', { source: value }); if (r.ok) { setSource(value); setSessionRevision(r.data.sessionRevision || 0); setReplay(null); setRunHops([]); setResetKey((n) => n + 1); setError(''); setStoryNotice(''); return true; } setError(r.data.message); return false; };
  useEffect(() => { if (storyOn && source === 'real') { setStoryRestoring(true); enterStory.current().finally(() => { if (storyMounted.current) setStoryRestoring(false); }); } }, [source]);
  useEffect(() => () => { storyMounted.current = false; storyActive.current = false; }, []);
  const reset = async () => { const r = await post('/api/reset'); if (r.ok) { setSource('mock'); setSessionRevision(r.data.sessionRevision || 0); setEvaluator('per_call'); setPack('airlines'); setReplay(null); setResetKey((n) => n + 1); setRunHops([]); setError(''); window.dispatchEvent(new Event('asg:reset')); } else setError(r.data.message); };
  const changePack = async (value) => {
    if (storyActive.current) return;
    const r = await post('/api/session/new');
    if (!r.ok) { setError(r.data.message); return; }
    setPack(value); setSessionRevision(r.data.sessionRevision); setReplay(null); setRunHops([]); setResetKey((n) => n + 1); setError('');
  };
  useEffect(() => {
    const choose = (event) => {
      if (event.detail?.on === true) enterStory.current();
    };
    window.addEventListener('story:view', choose);
    return () => window.removeEventListener('story:view', choose);
  }, []);
  const toggleStory = useCallback((on) => {
    const leaving = storyActive.current && !on;
    storyActive.current = on;
    setStoryOn(on);
    if (!leaving) return;
    // Exit resynchronizes both responsive toggles from the shared Demo preference.
    try { localStorage.setItem(storyKey('asg'), 'demo'); } catch { /* storage blocked */ }
    setStoryKeyValue((n) => n + 1);
    const url = new URL(window.location.href); url.searchParams.delete('story');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }, []);
  enterStory.current = async () => {
    if (storyStarting.current) return;
    storyStarting.current = true;
    try {
      if (source === 'real') {
        const switched = await mode('mock');
        if (storyMounted.current && (!storyStarting.current || !storyActive.current)) return;
        if (!switched) {
          if (storyMounted.current) {
            try { localStorage.setItem(storyKey('asg'), 'demo'); } catch { /* storage blocked */ }
            storyActive.current = false; setStoryOn(false); setStoryKeyValue((n) => n + 1);
          }
          return;
        }
        if (!storyMounted.current) return;
        setStoryNotice('Story is using this lab’s simulated Mock run. Its Play for me actions run only in Mock.');
      }
      if (!storyStarting.current || !storyMounted.current) return;
      try { localStorage.setItem(storyKey('asg'), 'story'); } catch { /* storage blocked */ }
      storyActive.current = true; setStoryOn(true); setStoryKeyValue((n) => n + 1);
    } finally { storyStarting.current = false; }
  };
  const realHint = info?.realAvailable === false ? `Real is unavailable. Missing: ${info.realMissing?.join(', ') || 'valid settings'}. ${info.realHelp || ''}` : 'Real measures two read-only tools on an existing door.';
  const navigation = <><div className="app-mode-mobile"><span className="kicker">Mode</span><span className="seg" role="group" aria-label="Mode"><button type="button" data-testid="mode-mock-mobile" aria-pressed={source !== 'real'} aria-disabled={storyOn || undefined} title={storyOn ? 'Story uses the simulated Mock run in this lab.' : undefined} onClick={() => !storyOn && source !== 'mock' && mode('mock')}>Mock</button><button type="button" data-testid="mode-real-mobile" aria-pressed={source === 'real'} aria-disabled={storyOn || (info ? info.realAvailable === false : false)} title={storyOn ? 'Story uses the simulated Mock run in this lab.' : info?.realAvailable === false ? realHint : undefined} onClick={() => !storyOn && info?.realAvailable && source !== 'real' && mode('real')}>Real{info?.realAvailable === false ? ' 🔒' : ''}</button></span></div><nav className="shell-nav sheet__nav" aria-label="Sections">{[['agent', 'Agent chat'], ['policy', 'Policy check'], ['measured', 'Measured'], ['guide', 'Guide']].map(([id, label]) => <a href={`#${id}`} key={id} aria-current={section === id ? 'page' : undefined} onClick={(event) => { event.preventDefault(); goFromMenu(id); }}>{label}</a>)}</nav><div className="app-story-mobile"><StoryToggle key={`mobile-${storyKeyValue}`} prefix="asg" onChange={toggleStory} /></div></>;
  return <div className={`app ${presenter ? 'presenter' : ''}`}><a className="skip-link" href="#main">Skip to content</a><header className="shell-bar"><div className="shell-brand"><span className="brand-mark" aria-hidden="true">◆</span><span className="shell-brand__text"><h1>Agent session guard</h1><span className="shell-brand__tag">Session-aware agent policy</span></span></div><TopMenu mode={{ value: source === 'real' ? 'real' : 'mock', onChange: (value) => { if (!storyOn) mode(value); }, realAvailable: storyOn ? false : info ? info.realAvailable : null, realHint: storyOn ? 'Story uses the simulated Mock run in this lab.' : realHint }} vertical={{ value: pack, options: info?.packs || [], onChange: changePack }} theme={{ value: theme, onChange: setTheme }} fontSize={{ value: fontSize, onChange: setFontSize }} present={{ active: presenter, onToggle: () => setPresenter((old) => !old), label: 'Presenter (Alt+P)' }} talkTrack={{ active: talk, onToggle: () => setTalk((old) => !old) }} help={{ onClick: () => setHelp(true) }} version="0.1.0" onReset={reset} extra={<StoryToggle key={storyKeyValue} prefix="asg" onChange={toggleStory} />}>{navigation}</TopMenu></header>
    {error && <div className="page-error notice" data-tone="error" role="alert"><p className="notice__body">{error}</p></div>}
    {storyNotice && <p className="notice story-mode-notice" role="status" data-testid="story-mock-notice">{storyNotice}</p>}
    {storyRestoring && <p className="notice story-mode-notice" role="status" data-testid="story-restoring">Restoring Story in simulated Mock… Other actions are paused.</p>}
    <main id="main" inert={(storyOn && source !== 'mock') || undefined}>{(!source || (storyOn && source !== 'mock')) ? <p role="status">Loading the current session…</p> : <>{section === 'agent' && <AgentRunTab pack={pack} prompts={info?.chips?.map((chip) => chip.text) || []} evaluator={evaluator} onEvaluator={setEvaluator} resetKey={resetKey} onRun={setRunHops} replay={replay} onReplayDone={onReplayDone} sessionRevision={sessionRevision} onSessionRevision={setSessionRevision} source={source} />}{section === 'policy' && <PolicyCheckTab resetKey={resetKey} onReplay={startReplay} onSessionRevision={setSessionRevision} />}{section === 'measured' && <MeasuredTab source={storyOn ? 'mock' : source} resetKey={resetKey} />}{section === 'guide' && <section className="page-section"><p className="kicker">Guide</p><h2>Compared with AWS Greenlight</h2>{HELP_SECTIONS.slice(1).map((item) => <section className="card guide-card" key={item.heading}><h2>{item.heading}</h2>{item.body.map((text) => <p key={text}>{text}</p>)}</section>)}</section>}</>}</main>
        <footer className="lab-footer">Scripted agent · simulated Mock calls · session-aware evaluator UNVERIFIED for Privilege · no LLM or formal verification</footer><ModeModal mode={source} suppress={storyOn} storageKey="asg-mode" lines={{ mock: 'All agent calls are simulated. Session context is lab-illustrated, UNVERIFIED for Privilege. Nothing leaves this machine.', real: 'Per-call measured on an existing door with two read-only tools. Session context remains lab-illustrated, UNVERIFIED for Privilege.' }} /><HelpDialog isOpen={help} onClose={() => setHelp(false)} sections={HELP_SECTIONS} storageKey="asg-help" /><TalkTrackDialog isOpen={talk || presenter} onClose={() => { setTalk(false); setPresenter(false); }} talk={TALK_TRACK} storageKey="asg-talk" />{storyOn && source === 'mock' && <Suspense fallback={<p role="status">Loading story…</p>}><StoryRoot section={section} go={goFromMenu} hops={runHops} onExit={() => toggleStory(false)} /></Suspense>}
  </div>;
}
