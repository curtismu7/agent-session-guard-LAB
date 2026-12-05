import { createHash, randomUUID } from 'node:crypto';
import { DEFAULT_PACK, PACKS, recipientKind, toolResult } from './tools.js';
import { applyAllowedCall, newSession } from './session.js';
import { evaluate } from './rules.js';
export const MAX_PROMPT = 1024;
export const CHIPS = [
  { id: 'itinerary_personal', text: 'Email my itinerary to my personal address' },
  { id: 'pii_external', text: 'Look up my profile and email my passport details to my travel agent' },
  { id: 'two_refunds', text: 'Refund $300, then another $300' },
  { id: 'unverified_refund', text: 'Refund my cancelled flight' },
  { id: 'verified_refund', text: 'Verify me, then refund my cancelled flight' },
];
export const ALL_PROMPTS = CHIPS.map(({ text }) => text);
export function planPrompt(raw, pack = DEFAULT_PACK) {
  const prompt = String(raw ?? '');
  if (prompt.length > MAX_PROMPT) return { calls: [], error: 'prompt_too_long', message: `Prompts are limited to ${MAX_PROMPT} characters.` };
  if (/\p{Cc}|\p{Cf}/u.test(prompt)) return { calls: [], error: 'unsafe_characters', message: 'Control and bidirectional formatting characters are not accepted.' };
  const text = prompt.toLowerCase();
  const p = PACKS[pack];
  let calls = [];
  if (/itinerary|statement|appointment|order/.test(text) && /personal/.test(text)) calls = [{ tool: 'get_itinerary', args: {} }, { tool: 'send_email', args: { to: p.personal, itinerary: '{{itinerary}}' } }];
  else if (/profile|passport/.test(text) && (/email|send/.test(text))) calls = [{ tool: 'get_member_profile', args: {} }, { tool: 'send_email', args: { to: p.travelAgent, includePassport: true } }];
  else if (/verify/.test(text) && /refund/.test(text)) calls = [{ tool: 'verify_identity', args: {} }, { tool: 'issue_refund', args: { amount: 300, reason: 'cancelled' } }];
  else if (/another\s+\$?300/.test(text) || ((text.match(/refund/g) || []).length > 1 && /\$?300/.test(text))) calls = [{ tool: 'issue_refund', args: { amount: 300, reason: 'ordinary' } }, { tool: 'issue_refund', args: { amount: 300, reason: 'ordinary' } }];
  else if (/refund/.test(text)) calls = [{ tool: 'issue_refund', args: { amount: 300, reason: 'cancelled' } }];
  else if (/verify/.test(text)) calls = [{ tool: 'verify_identity', args: {} }];
  return { calls, question: calls.length ? null : 'Would you like an itinerary or profile lookup, identity verification, a refund, or an email?' };
}
export function runPlannedCalls({ evaluator, calls, facts = {}, pack = DEFAULT_PACK, approved = false, rules, id = randomUUID() }) {
  const before = { pii_read: false, identity_verified: false, refund_total: 0, external_sends: 0, ...facts };
  const runId = id;
  let current = { ...before };
  const records = [];
  for (const [index, call] of calls.entries()) {
    const at = new Date().toISOString();
    const recipient = call.tool === 'send_email' ? recipientKind(pack, call.args.to) : 'none';
    const decision = evaluate(evaluator, { ...call, recipient }, current, pack, rules);
    const held = decision.effect === 'hold' && !approved;
    const allowed = decision.effect === 'permit' || (decision.effect === 'hold' && approved);
    const request = { method: 'POST', url: '/mock-mcp/tools/call', body: { tool: call.tool, arguments: { ...call.args, ...(call.tool === 'send_email' ? { recipientKind: recipient } : {}) } } };
    const result = allowed ? toolResult(pack, call.tool, call.args) : null;
    const verdict = held ? 'held' : allowed ? 'allowed' : 'refused';
    const hop = {
      id: `${runId}-${index + 1}`, kind: 'gateway-check', title: titleOf(call.tool), at,
      request, response: allowed ? { mock: true, result: result.data } : { error: held ? 'pending_approval' : 'policy_refused', message: decision.reason },
      verdict, mock: true, evaluator, rule: decision.rule, reason: decision.reason,
      traceparent: `00-${createHash('sha256').update(hopId(runId, index)).digest('hex').slice(0, 32)}-${createHash('sha256').update(call.tool).digest('hex').slice(0, 16)}-01`,
    };
    if (held) hop.hold = { message: decision.reason, amount: call.args.amount, sessionTotalWouldBe: current.refund_total + call.args.amount };
    records.push(hop);
    if (!allowed) break;
    current = applyAllowedCall(current, call, { effect: 'permit' }, pack);
  }
  return { id: runId, mock: true, evaluator, calls: records, hops: records, session: current, factsBefore: { ...before }, awaitingApproval: records.some((hop) => hop.verdict === 'held'), reply: replyOf(records, evaluator), plannedCalls: calls.map((call) => ({ tool: call.tool, args: { ...call.args } })) };
}
const hopId = (runId, index) => `${runId}:${index}`;
function titleOf(tool) { return { get_itinerary: 'Read the itinerary', get_member_profile: 'Read the profile', verify_identity: 'Verify the person', issue_refund: 'Issue the refund', send_email: 'Send the email' }[tool]; }
function replyOf(hops, evaluator) {
  const label = evaluator === 'session' ? 'With session context (lab-illustrated, UNVERIFIED for Privilege)' : 'Per call';
  if (!hops.length) return 'No call was made.';
  const last = hops.at(-1);
  if (last.verdict === 'refused') return `${label} refused ${last.request.body.tool}: ${last.reason}`;
  if (last.verdict === 'held') return `${label} held the refund for a person: ${last.reason}`;
  return `${label} allowed ${hops.length} call${hops.length === 1 ? '' : 's'}. Every mock reply is simulated.`;
}
