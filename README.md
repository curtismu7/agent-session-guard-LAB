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

Real measures only two existing read-only tools on an existing Privilege door, in two fresh-token sequences. It creates no Privilege objects and sends no approval push. Chat remains simulated in Real; its observability panel still describes Mock evidence. Measured observability shows locally received responses and explicit not-logged lanes, not a tenant log export. Real is enabled only after the owner supplies valid values in this lab's own `.env`, following `.env.example`, and restarts.

Shipped: public repo `curtismu7/agent-session-guard-LAB` (tag `v0.1.0`), shelf card `agent-session-guard-lab` (catalog D154, port 7845), lab-proxy route `https://local.ping-devops.com:8443/agent-session-guard/`, and a submodule pin in `AI-DEMO-Standalone`. Development used loopback-only stub doors, never live tenant credentials; Real is measure-only against the owner's existing door.

## Shared components

Except for the provisional files below, shared components were vendored byte-for-byte from AI-DEMO-Standalone `shared/` at commit `dc352f7409783e90941b6eceb981b8786efb285f`. Pin files assert the integrity of the local bytes; they do **not** prove that every file equals that canonical commit. Never edit a vendored copy as part of ordinary development. Re-vendor with `cp`, regenerate its pin and rerun `npm test`.

Provisional local deltas, retained only with failing-first product tests and recorded in `docs/FINAL-UI-CONVERSION.md`: TopologyView omits unrelated fallback graph synthesis, Story overlay uses the lab's supported placement behavior, and one agent-run test uses a whitespace-tolerant jsdom assertion. Their local pin hashes prove these exact as-built bytes, not canonical equality. UI look corrections live in lab-owned `app.css`; pinned component files were not edited for those overrides.

The diagram integration is `agent-session-guard-flow`; its separate diagram-studio PR remains an integration dependency until independently reviewed, merged and re-vendored. Canonical Story/topology fixes must likewise come from a merged shared source before they are adopted here.

The lab has no sign-in, no LLM, no live tenant access during development, and no Privilege objects to create or name. See `docs/specs/2026-12-04-agent-session-guard-lab.md` and `docs/FINAL-UI-CONVERSION.md` for acceptance evidence and remaining limits.
