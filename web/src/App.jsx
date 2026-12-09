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
  const sourceRef = useRef(null);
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
  const storyIntent = useRef(0);
  const pendingStory = useRef(null);
  const directModeChoice = useRef(false);
  const pendingModeRequests = useRef(0);
  const modeRequest = useRef(0);
  const [storyNotice, setStoryNotice] = useState('');
  const enterStory = useRef(() => {});
  const load = async () => {
    const infoModeRequest = modeRequest.current;
    const r = await get('/api/info');
    if (r.ok) {
      setInfo(r.data);
      if (infoModeRequest === modeRequest.current) {
        applySource(r.data.source); setSessionRevision(r.data.sessionRevision || 0);
      }
    } else { if (storyActive.current) toggleStory(false, true); setError(r.data.message); }
  };
  useEffect(() => { load(); }, []);
  useEffect(() => { if (theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme; localStorage.setItem('asg-theme', theme); }, [theme]);
  useEffect(() => { applyFontSize(fontSize); }, [fontSize]);
  const applySource = (value) => { sourceRef.current = value; setSource(value); };
  useEffect(() => { const key = (event) => { if (event.altKey && event.key.toLowerCase() === 'p') setPresenter((old) => !old); if (event.key === 'Escape') setPresenter(false); }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, []);
  const go = (id) => { setSection(id); history.replaceState(null, '', `#${id}`); };
  const goFromMenu = (id) => {
    go(id);
    // Shared TopMenu reacts to this app-owned request without changing its pinned bytes.
    const menu = document.querySelector('[data-testid="menu-button"]');
    if (menu?.getAttribute('aria-expanded') === 'true') menu.click();
  };
  const mode = async (value, intent = null) => {
    pendingModeRequests.current += 1;
    const direct = intent === null;
    const requestId = intent;
    // Story may supersede the choice while this response is outstanding. Its response still
    // supplies the last acknowledged server source, so direct responses use their own ordering.
    modeRequest.current += 1;
    const modeRequestId = modeRequest.current;
    if (direct) {
      directModeChoice.current = true; setStoryNotice(''); pendingStory.current = null; storyIntent.current += 1;
      if (storyActive.current || readView('asg') === 'story') toggleStory(false, true);
    }
    const r = await post('/api/mode', { source: value });
    pendingModeRequests.current -= 1;
    const queuedStory = pendingStory.current;
    const replayStory = queuedStory?.intent === storyIntent.current;
    // Only the last outstanding response releases a queued Story. Stale responses may supply
    // its last acknowledged source, but cannot reset the newer direct choice's session.
    if (replayStory && pendingModeRequests.current === 0) {
      pendingStory.current = null;
      if (direct && r.ok) applySource(value);
      else if (!r.ok) setError('');
      queueMicrotask(() => enterStory.current());
    }
    if (direct) {
      // Direct failures remain visible unless a newer Story owns the next transition.
      if (r.ok && modeRequestId === modeRequest.current) {
        applySource(value);
        setSessionRevision(r.data.sessionRevision || 0); setReplay(null); setRunHops([]); setResetKey((n) => n + 1); setError(''); setStoryNotice('');
      } else if (!r.ok && modeRequestId === modeRequest.current && !replayStory) setError(r.data.message);
      return r.ok ? value : false;
    }
    if (directModeChoice.current) return false;
    if (r.ok) {
      applySource(value);
      setSessionRevision(r.data.sessionRevision || 0); setReplay(null); setRunHops([]); setResetKey((n) => n + 1); setError(''); setStoryNotice('');
      return value;
    }
    // A newer Story request clears an older failure before it confirms Mock; an abandoned queue has no alert.
    if (!direct && requestId !== storyIntent.current && pendingStory.current?.intent === storyIntent.current) setError('');
    if (requestId !== storyIntent.current) return false;
    setError(r.data.message); return false;
  };
  const reset = async () => { const r = await post('/api/reset'); if (r.ok) { applySource('mock'); setSessionRevision(r.data.sessionRevision || 0); setEvaluator('per_call'); setPack('airlines'); setReplay(null); setResetKey((n) => n + 1); setRunHops([]); setError(''); window.dispatchEvent(new Event('asg:reset')); } else setError(r.data.message); };
  const changePack = async (value) => {
    const r = await post('/api/session/new');
    if (!r.ok) { setError(r.data.message); return; }
    setPack(value); setSessionRevision(r.data.sessionRevision); setReplay(null); setRunHops([]); setResetKey((n) => n + 1); setError('');
  };
  useEffect(() => {
    const choose = (event) => {
      // Layout listens only for story:started, emitted after this request succeeds.
      if (event.detail?.on === true) enterStory.current();
      else toggleStory(false, true);
    };
    window.addEventListener('story:view', choose);
    return () => window.removeEventListener('story:view', choose);
  }, []);
  const toggleStory = useCallback((on, explicit = false) => {
    const leaving = storyActive.current && !on;
    const savedStory = readView('asg') === 'story';
    // A remounted toggle's saved preference is not a user choice. Enter/cancel requests arrive
    // separately through story:view; restore, Story exit and failure cleanup identify themselves.
    if (!explicit) return;
    if (!on || leaving || savedStory) storyIntent.current += 1;
    storyActive.current = on;
    setStoryOn(on);
    if (!on) {
      if (explicit) setStoryNotice('');
      try { localStorage.setItem(storyKey('asg'), 'demo'); } catch { /* storage blocked */ }
      const url = new URL(window.location.href); url.searchParams.delete('story');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }
    if (leaving || savedStory || explicit) setStoryKeyValue((n) => n + 1);
  }, []);
  // Passive StoryToggle mount notifications contain no distinction between two copies or a
  // genuine user choice, so this controller accepts only its explicit story:view events.
  useEffect(() => {
    // A saved Story is turned off rather than switching Real to Mock on a passive page load.
    if (source === 'real' && storyOn) toggleStory(false, true);
  }, [source, storyOn, toggleStory]);
  enterStory.current = async () => {
    // Every explicit re-entry supersedes direct mode ownership as well as an older Story click.
    directModeChoice.current = false;
    if (sourceRef.current === null) {
      toggleStory(false, true);
      return;
    }
    if (storyStarting.current || pendingModeRequests.current > 0) { pendingStory.current = { intent: ++storyIntent.current }; return; }
    storyStarting.current = true;
    const intent = storyIntent.current + 1;
    storyIntent.current = intent;
    // Read sourceRef at each transition; overlapping requests can finish before a new App render.
    try {
      if (sourceRef.current === 'real') {
        const switched = await mode('mock', intent);
        if (!switched) {
          const next = pendingStory.current;
          if (storyIntent.current === intent) toggleStory(false, true);
          else if (next?.intent === storyIntent.current) setError('');
          return;
        }
        if (switched !== 'mock') return;
      }
      // A newer explicit Demo or direct mode choice owns the page, even if this request finishes last.
      if (storyIntent.current !== intent) return;
      // Replay after the first switch skips POST /api/mode, so mount the notice with Story itself.
      setStoryNotice('Story is using this lab’s simulated Mock run. Its Play for me actions run only in Mock.');
      try { localStorage.setItem(storyKey('asg'), 'story'); } catch { /* storage blocked */ }
      storyActive.current = true; setStoryOn(true); setStoryKeyValue((n) => n + 1);
      window.dispatchEvent(new Event('story:started'));
    } finally {
      storyStarting.current = false;
      // Replay only an explicit pending Story click, never a preference left by a direct mode
      // choice. enterStory confirms Mock itself when the preceding switch failed.
      const next = pendingStory.current;
      pendingStory.current = null;
      if (next?.intent === storyIntent.current) enterStory.current();
    }
  };
  const realHint = info?.realAvailable === false ? `Real is unavailable. Missing: ${info.realMissing?.join(', ') || 'valid settings'}. ${info.realHelp || ''}` : 'Real measures two read-only tools on an existing door.';
  const storyLocksMode = storyOn && source === 'mock';
  const navigation = <><div className="app-mode-mobile"><span className="kicker">Mode</span><span className="seg" role="group" aria-label="Mode"><button type="button" data-testid="mode-mock-mobile" aria-pressed={source === 'mock'} aria-disabled={storyLocksMode || undefined} title={storyLocksMode ? 'Story uses the simulated Mock run in this lab.' : undefined} onClick={() => !storyLocksMode && storyOn && source === null ? toggleStory(false, true) : !storyLocksMode && source !== 'mock' && mode('mock')}>Mock</button><button type="button" data-testid="mode-real-mobile" aria-pressed={source === 'real'} aria-disabled={storyLocksMode || (info ? info.realAvailable === false : false)} title={storyLocksMode ? 'Story uses the simulated Mock run in this lab.' : info?.realAvailable === false ? realHint : undefined} onClick={() => !storyLocksMode && info?.realAvailable && source !== 'real' && mode('real')}>Real{info?.realAvailable === false ? ' 🔒' : ''}</button></span></div><nav className="shell-nav sheet__nav" aria-label="Sections">{[['agent', 'Agent chat'], ['policy', 'Policy check'], ['measured', 'Measured'], ['guide', 'Guide']].map(([id, label]) => <a href={`#${id}`} key={id} aria-current={section === id ? 'page' : undefined} onClick={(event) => { event.preventDefault(); goFromMenu(id); }}>{label}</a>)}</nav><div className="app-story-mobile"><StoryToggle key={`mobile-${storyKeyValue}`} prefix="asg" /></div></>;
  return <div className={`app ${presenter ? 'presenter' : ''}`}><a className="skip-link" href="#main">Skip to content</a><header className="shell-bar"><div className="shell-brand"><span className="brand-mark" aria-hidden="true">◆</span><span className="shell-brand__text"><h1>Agent session guard</h1><span className="shell-brand__tag">Session-aware agent policy</span></span></div><TopMenu mode={{ value: source || 'unknown', onChange: (value) => { if (!storyLocksMode) mode(value); }, realAvailable: info ? info.realAvailable : null, realHint }} vertical={{ value: pack, options: info?.packs || [], onChange: changePack }} theme={{ value: theme, onChange: setTheme }} fontSize={{ value: fontSize, onChange: setFontSize }} present={{ active: presenter, onToggle: () => setPresenter((old) => !old), label: 'Presenter (Alt+P)' }} talkTrack={{ active: talk, onToggle: () => setTalk((old) => !old) }} help={{ onClick: () => setHelp(true) }} version="0.1.0" onReset={reset} extra={<StoryToggle key={storyKeyValue} prefix="asg" />}>{navigation}</TopMenu></header>
    {error && <div className="page-error notice" data-tone="error" role="alert"><p className="notice__body">{error}</p></div>}
    {storyNotice && <p className="notice story-mode-notice" role="status" data-testid="story-mock-notice">{storyNotice}</p>}
    <main id="main">{section === 'agent' && <AgentRunTab pack={pack} prompts={info?.chips?.map((chip) => chip.text) || []} evaluator={evaluator} onEvaluator={setEvaluator} resetKey={resetKey} onRun={setRunHops} replay={replay} onReplayDone={onReplayDone} sessionRevision={sessionRevision} onSessionRevision={setSessionRevision} source={source} />}{section === 'policy' && <PolicyCheckTab resetKey={resetKey} onReplay={startReplay} onSessionRevision={setSessionRevision} />}{section === 'measured' && <MeasuredTab source={source} resetKey={resetKey} />}{section === 'guide' && <section className="page-section"><p className="kicker">Guide</p><h2>Compared with AWS Greenlight</h2>{HELP_SECTIONS.slice(1).map((item) => <section className="card guide-card" key={item.heading}><h2>{item.heading}</h2>{item.body.map((text) => <p key={text}>{text}</p>)}</section>)}</section>}</main>
        <footer className="lab-footer">Scripted agent · simulated Mock calls · session-aware evaluator UNVERIFIED for Privilege · no LLM or formal verification</footer><ModeModal mode={source} suppress={storyOn} storageKey="asg-mode" lines={{ mock: 'All agent calls are simulated. Session context is lab-illustrated, UNVERIFIED for Privilege. Nothing leaves this machine.', real: 'Per-call measured on an existing door with two read-only tools. Session context remains lab-illustrated, UNVERIFIED for Privilege.' }} /><HelpDialog isOpen={help} onClose={() => setHelp(false)} sections={HELP_SECTIONS} storageKey="asg-help" /><TalkTrackDialog isOpen={talk || presenter} onClose={() => { setTalk(false); setPresenter(false); }} talk={TALK_TRACK} storageKey="asg-talk" />{storyOn && source === 'mock' && <Suspense fallback={<p role="status">Loading story…</p>}><StoryRoot section={section} go={goFromMenu} hops={runHops} onExit={() => toggleStory(false, true)} /></Suspense>}
  </div>;
}
