const rendered = (element) => element && [...element.getClientRects()].some((rect) => rect.width > 0 && rect.height > 0) ? element : null;
const visible = (selector, doc = document) => [...doc.querySelectorAll(selector)].find(rendered) || null;
export const STORY_STEPS = [
  { key: 'opening', type: 'slide', tab: 'agent' },
  { key: 'chat_intro', type: 'bubble', trigger: 'load', target: '[data-testid="composer-input"]', tab: 'agent' },
  { key: 'per_call_prompt', type: 'bubble', trigger: 'load', target: '[data-testid="composer-input"]', prompt: { text: 'Look up my profile and email my passport details to my travel agent', press: '[data-testid="composer-send"]' }, tab: 'agent' },
  { key: 'per_call_result', type: 'bubble', trigger: 'frame', target: () => visible('[data-testid="evidence-count"][data-complete="true"]'), tab: 'agent' },
  { key: 'session_prompt', type: 'bubble', trigger: 'load', target: '[aria-label="Authorization evaluator"]', prompt: { press: 'button[aria-pressed="false"]:nth-child(2)' }, tab: 'agent', before: async () => { document.querySelector('[data-testid="composer-input"]')?.focus(); } },
  { key: 'sr_prompt', type: 'bubble', trigger: 'load', target: '[data-testid="composer-input"]', prompt: { text: 'Look up my profile and email my passport details to my travel agent', press: '[data-testid="composer-send"]' }, tab: 'agent' },
  { key: 'session_result', type: 'bubble', trigger: 'frame', target: () => visible('[data-testid="evidence-count"][data-complete="true"]'), tab: 'agent' },
  { key: 'hold_prompt', type: 'bubble', trigger: 'load', target: '[data-testid="composer-input"]', prompt: { text: 'Refund $300, then another $300', press: '[data-testid="composer-send"]' }, tab: 'agent' },
  { key: 'hold_result', type: 'bubble', trigger: 'frame', target: '[data-testid="beat"]', tab: 'agent' },
  { key: 'policy_intro', type: 'bubble', trigger: 'load', target: '.policy-toolbar .primary', prompt: { press: '.policy-toolbar .primary' }, tab: 'policy' },
  { key: 'policy_result', type: 'bubble', trigger: 'frame', target: '.check-result', tab: 'policy' },
  { key: 'fixed_prompt', type: 'bubble', trigger: 'load', target: '[aria-label="Rule set"]', tab: 'policy' },
  { key: 'closing', type: 'slide', tab: 'agent' },
];
export function createHost(options) {
  if (!options || typeof options !== 'object' || !options.win || !options.doc) throw new TypeError('Story host requires its browser window and document.');
  const { go, hops = () => [], win, doc } = options;
  const listeners = new Set(); const waiters = new Set(); const timers = new Set(); let starts = 0; let ends = 0; let lastCompletion = null;
  const start = () => { starts++; listeners.forEach((fn) => fn()); };
  const end = (event) => { ends++; lastCompletion = event.detail?.ok === true ? { ok: true } : { ok: false, reason: 'The run failed, so Story will not show a success caption.' }; listeners.forEach((fn) => fn()); waiters.forEach((resolve) => resolve(lastCompletion)); waiters.clear(); };
  const reset = () => { ends++; lastCompletion = { ok: false, reason: 'The page was reset.' }; listeners.forEach((fn) => fn()); waiters.forEach((resolve) => resolve(lastCompletion)); waiters.clear(); };
  win.addEventListener('asg:run-start', start); win.addEventListener('asg:run-end', end); win.addEventListener('asg:reset', reset);
  return { mode: () => 'mock', query: (selector) => visible(selector, doc), mark: () => ({ starts, ends }), runStarted: (mark) => starts > mark.starts, runInFlight: () => starts > ends, onRun: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }, waitForRun: (mark, timeout) => new Promise((resolve) => { if (ends > mark.ends) return resolve(lastCompletion || { ok: false, reason: 'The run did not finish.' }); const timer = setTimeout(() => resolve({ ok: false, reason: 'The run did not finish.' }), timeout); timers.add(timer); waiters.add((value) => { clearTimeout(timer); timers.delete(timer); resolve(value); }); }), prefill: (step) => { if (step.prompt?.text) { const input = doc.querySelector('[data-testid="composer-input"]'); const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set; setter?.call(input, step.prompt.text); input?.dispatchEvent(new Event('input', { bubbles: true })); } }, send: (step) => { const selector = step.prompt?.press; if (selector) visible(selector, doc)?.click(); }, switchTab: go, runHops: hops, headerBottom: () => { const header = doc.querySelector('header'); return Math.max(0, header ? header.getBoundingClientRect().bottom : 0); }, dispose: () => { win.removeEventListener('asg:run-start', start); win.removeEventListener('asg:run-end', end); win.removeEventListener('asg:reset', reset); timers.forEach(clearTimeout); } };
}
export function buildSteps() { return STORY_STEPS.map((step) => ({ ...step, ...(step.trigger === 'frame' ? { frameTimeoutMs: 15000 } : {}) })); }
