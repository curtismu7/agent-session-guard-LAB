# Agent session guard

**Tier: Demo.** A local, Offline-first scripted-agent lab that compares per-call authorization with an explicitly lab-illustrated session-aware evaluator, plus an exhaustive check of a declared finite request model. The session evaluator is **UNVERIFIED for Privilege**. The checker is not Cedar, SMT, formal verification, or a measurement of AWS Greenlight.

Structure copied from cedar-in-privilege-LAB and hitl-mfa-lab-LAB; scenario content is new.

## Run and test

- Node 26: `npm ci && npm test` (server and web suites)
- Local app: `npm start` → `http://127.0.0.1:7845/`
- Build: `npm run build`
- Preflight: `npm run doctor`
- Reset: `npm run reset`
- Loopback Docker (OrbStack): `docker compose up --build -d`

The app has four pages: Agent chat, Policy check, Measured (Real only), and Guide. It includes four story packs, Story mode, sequence/evidence/topology views, a presenter mode, and a run-observability panel. Draft checks the 2,592 feasible requests in the declared 6,480-tuple model; Fixed is the clean comparison. An approval resumes the held run with its original identity, calls, pre-run facts, pack, evaluator and policy snapshot.

## Mock and Real boundaries

Mock is the default and needs no settings. Its calls, chat and session-aware decisions are simulated. Observability shows stored simulated events and explicitly not-logged layers; it does not read product logs.

Real measures only two existing read-only tools on an existing Privilege door, in two fresh-token sequences. It creates no Privilege objects and sends no approval push. Chat remains simulated in Real; its observability panel still describes Mock evidence. Measured observability shows locally received responses and explicit not-logged lanes, not a tenant log export. Real is enabled only after the owner supplies valid values in this lab's own `.env`, following `.env.example`, and restarts.

Development and browser verification used loopback-only stub doors, never live tenant credentials. The Docker image and CI configuration are local; no GitHub Actions run has occurred. Catalog id **D154** is local only. Proxy/shelf registration, a GitHub repository, pushes/PRs for this lab, release and meta-repo submodule changes are deliberately parked pending owner approval. The acceptance criterion naming the proxy URL therefore remains owner-dependent; direct-loopback browser verification is used instead.

## Shared components

Except for the provisional files below, shared components were vendored byte-for-byte from AI-DEMO-Standalone `shared/` at commit `dc352f7409783e90941b6eceb981b8786efb285f`. Pin files assert the integrity of the local bytes; they do **not** prove that every file equals that canonical commit. Never edit a vendored copy as part of ordinary development. Re-vendor with `cp`, regenerate its pin and rerun `npm test`.

Provisional local deltas, retained only with failing-first product tests and recorded in `docs/FINAL-UI-CONVERSION.md`: TopologyView omits unrelated fallback graph synthesis, Story overlay uses the lab's supported placement behavior, and one agent-run test uses a whitespace-tolerant jsdom assertion. Their local pin hashes prove these exact as-built bytes, not canonical equality. UI look corrections live in lab-owned `app.css`; pinned component files were not edited for those overrides.

The diagram integration is `agent-session-guard-flow`; its separate diagram-studio PR remains an integration dependency until independently reviewed, merged and re-vendored. Canonical Story/topology fixes must likewise come from a merged shared source before they are adopted here.

The lab has no sign-in, no LLM, no live tenant access during development, and no Privilege objects to create or name. See `docs/specs/2026-12-04-agent-session-guard-lab.md` and `docs/FINAL-UI-CONVERSION.md` for acceptance evidence and remaining limits.
