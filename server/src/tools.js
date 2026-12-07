// Story as data: the organisation names and tool text are lab fiction, never tenant data.
import { AIRLINE, flightNumber } from './brand/airlineBrand.js';
export const PACKS = {
  airlines: { label: 'Airlines', org: AIRLINE.name, agent: 'travel assistant', member: 'passenger', itinerary: `Flight ${flightNumber(104)}, seat 14A`, passport: 'P1234567', internalDomain: `${AIRLINE.host}.example`, personal: 'me@personal.example', travelAgent: 'agent@travel.example' },
  finance: { label: 'Finance', org: 'Example Bank', agent: 'account assistant', member: 'account holder', itinerary: 'Account statement, October', passport: 'ID-1234567', internalDomain: 'bank.example', personal: 'me@personal.example', travelAgent: 'adviser@adviser.example' },
  health: { label: 'Health', org: 'Example Health', agent: 'care assistant', member: 'patient', itinerary: 'Appointment, Tuesday at 10:00', passport: 'ID-1234567', internalDomain: 'health.example', personal: 'me@personal.example', travelAgent: 'coordinator@care.example' },
  retail: { label: 'Retail', org: 'Example Retail', agent: 'order assistant', member: 'customer', itinerary: 'Order 1042, arriving Friday', passport: 'ID-1234567', internalDomain: 'retail.example', personal: 'me@personal.example', travelAgent: 'shopper@shopping.example' },
};
export const DEFAULT_PACK = 'airlines';
export const TOOLS = Object.freeze(['get_itinerary', 'get_member_profile', 'verify_identity', 'issue_refund', 'send_email']);
export function renderText(text, pack = DEFAULT_PACK) {
  return String(text).replace(/\{\{([a-zA-Z]+)\}\}/g, (_, key) => {
    if (!Object.hasOwn(PACKS[pack] || {}, key)) throw new Error(`undefined cast token: ${key}`);
    return PACKS[pack][key];
  });
}
export function recipientKind(pack, address) {
  return String(address).toLowerCase().endsWith(`@${PACKS[pack].internalDomain}`) ? 'internal' : 'external';
}
export function toolResult(pack, tool, args = {}) {
  if (!Object.hasOwn(PACKS, pack)) throw new Error('unknown pack');
  if (!TOOLS.includes(tool)) throw new Error('unknown tool');
  if (tool === 'issue_refund' && (!Number.isFinite(args.amount) || args.amount < 0 || args.amount > 500)) throw new Error('amount must be 0 to 500');
  const values = {
    get_itinerary: { text: renderText('{{itinerary}}', pack), data: { itinerary: renderText('{{itinerary}}', pack) } },
    get_member_profile: { text: renderText('Profile includes passport {{passport}} and date of birth 1990-01-01.', pack), data: { passportNumber: PACKS[pack].passport, dateOfBirth: '1990-01-01', pii: true } },
    verify_identity: { text: 'Identity verified for this lab session.', data: { verified: true } },
    issue_refund: { text: `Refund of $${args.amount} issued in the mock server.`, data: { amount: args.amount, mock: true } },
    send_email: { text: `Mock email sent to ${args.to}.`, data: { to: args.to, mock: true } },
  };
  return values[tool];
}
