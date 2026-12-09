# Agent session guard

**Tier: Demo.** A local, Offline-first scripted-agent lab that compares per-call authorization with an explicitly lab-illustrated session-aware evaluator, plus an exhaustive check of a declared finite request model. The session evaluator is **UNVERIFIED for Privilege**. The checker is not Cedar, SMT, formal verification, or a measurement of AWS Greenlight.

Structure copied from cedar-in-privilege-LAB and hitl-mfa-lab-LAB; scenario content is new. The default airlines pack reads PingAir Airlines and `pingair.example` from the byte-identical shared brand copy at `1f764b44`; the assistant label uses `AIRLINE.shortName`. Finance, health and retail retain their organizations. `content-pack.json` is source-authored in this lab (there is no content-pack generator); its old glossary identifier `airguard-fiction` stays stable while its visible wording changes.

## Run and test

- Node 26: `npm ci && npm test` (server and web suites)
- Local app: `npm start` → `https://local.ping-devops.com:8443/agent-session-guard/` (lab-proxy; direct loopback `http://127.0.0.1:7845/` also answers)
- Build: `npm run build`
- Preflight: `npm run doctor`
- Reset: `npm run reset`
- Loopback Docker (OrbStack): `docker compose up --build -d`

The app has four pages: Agent chat, Policy check, Measured (Real only), and Guide. It includes four story packs, Story mode, sequence/evidence/topology views, a presenter mode, and a run-observability panel. Draft checks the 2,592 feasible requests in the declared 6,480-tuple model; Fixed is the clean comparison. An approval resumes the held run with its original identity, calls, pre-run facts, pack, evaluator and policy snapshot.

## Mock and Real boundaries

Mock is the default and needs no settings. Its calls, chat and session-aware decisions are simulated. Observability shows stored simulated events and explicitly not-logged layers; it does not read product logs.

Real measures only two existing read-only tools on an existing Privilege door, in two fresh-token sequences. Its full Measured page carries the allowed/refused result cards plus the shared Sequence, Movie reel, Topology, Tokens and Flow views of the actual redacted exchanges; selecting a view or a hop's details never reruns the comparison. Tokens are discarded by the server, so the Tokens view lists the grants without inventing decoded claims. Reload restores only a saved result with GET; a mode change, Reset or an unfinished comparison does not restore or rerun it. Story is explicitly switched to Mock before it starts, including Play for me.

It creates no Privilege objects and sends no approval push. Chat remains simulated in Real; its observability panel still describes Mock evidence. Measured observability shows locally received responses and explicit not-logged lanes, not a tenant log export. Real has no held use case, approval endpoint or recordings-capture route; the held refund is Mock-only and never represents a Real hold. Real is enabled only after the owner supplies valid values in this lab's own `.env`, following `.env.example`, and restarts.

## Real check (owner only)

Doors for the owner: **lab-pftoken-full** (existing; not created or changed by this lab). Before the live take, run the owner's `~/Development/AI-DEMO2/scripts/gw-policy-check.sh lab-pftoken-full` and verify every gateway node permits only the intended read-only tools. In particular, a scope gate on `SearchIndexTool` would refuse sequence B's first call. Do not infer the door name from its URL if the local setup differs.

Real variable **names**: `PF_ISSUER`, `PF_CLIENT_ID`, `PF_CLIENT_SECRET`, `PF_SCOPE`, `DOOR_URL`, `SG_FIRST_TOOL`, `SG_SECOND_TOOL`. Values belong only in this lab's `.env`; the default tool names are `SearchIndexTool` and `CountTool`. No Real browser run is a development test: only the owner supplies tenant settings and performs this check.

1. With valid settings, select **Real → Measured → Run comparison**. Expected: REAL is selected; two fresh-token comparisons finish; both read-only tools report their observed HTTP statuses; every one of Sequence, Movie reel, Topology, Tokens and Flow displays the redacted Real exchanges; opening details makes no further calls.
2. Reload Measured. Expected: the saved result appears with GET only, without issuing new grants or tool calls. Reset or switch to Mock. Expected: the saved comparison disappears and no Real upstream is called.
3. On Agent chat, type **Verify me**. Expected: the chat is still simulated; no Real chat/session authorization is claimed. Select **Story**, then **Play for me**. Expected: the app first switches visibly to Mock and explains this; no Story action approves or sends a Real hold.
4. Optional controlled refusal: use an owner-prepared door policy that refuses all calls on the same door, then repeat step 1. Expected: both second-tool calls run and are refused, the summary reports the two observed refusals, and the five views retain the successful redacted grants alongside refused tool calls, with no tool-result success. Restore the read-only policy afterward and rerun the gateway-policy check. A per-call door policy cannot select only B's second call, so this check does not ask for one. There is no supported Real held-prompt check in this lab.

Shipped: public repo `curtismu7/agent-session-guard-LAB` (tag `v0.1.0`), shelf card `agent-session-guard-lab` (catalog D154, port 7845), lab-proxy route `https://local.ping-devops.com:8443/agent-session-guard/`, and a submodule pin in `AI-DEMO-Standalone`. Development used loopback-only stub doors, never live tenant credentials; Real is measure-only against the owner's existing door.

## Shared components

Except for the provisional files below, shared components were vendored byte-for-byte from AI-DEMO-Standalone `shared/` at commit `dc352f7409783e90941b6eceb981b8786efb285f`. Pin files assert the integrity of the local bytes; they do **not** prove that every file equals that canonical commit. Never edit a vendored copy as part of ordinary development. Re-vendor with `cp`, regenerate its pin and rerun `npm test`.

Provisional local deltas, retained only with failing-first product tests and recorded in `docs/FINAL-UI-CONVERSION.md`: TopologyView omits unrelated fallback graph synthesis, Story overlay uses the lab's supported placement behavior, `AgentColumn`/`FullScreen` respond only to a confirmed Story start, and one agent-run test uses a whitespace-tolerant jsdom assertion. Their local pin hashes prove these exact as-built bytes, not canonical equality. UI look corrections live in lab-owned `app.css`; pinned component files were not edited for those overrides.

The diagram integration is `agent-session-guard-flow`; its separate diagram-studio PR remains an integration dependency until independently reviewed, merged and re-vendored. Canonical Story/topology fixes must likewise come from a merged shared source before they are adopted here.

The lab has no sign-in, no LLM, no live tenant access during development, and no Privilege objects to create or name. See `docs/specs/2026-12-04-agent-session-guard-lab.md` and `docs/FINAL-UI-CONVERSION.md` for acceptance evidence and remaining limits.
