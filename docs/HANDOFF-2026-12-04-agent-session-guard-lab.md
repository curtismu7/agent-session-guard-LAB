# Owner clarifications (2026-12-04)

The authoritative policy-check model includes refund context `not_applicable | ordinary | cancelled` as an additional dimension; feasible requests prune impossible tool/context pairs. It checks 2,592 feasible requests from a 6,480-tuple Cartesian product. P3 governs cancelled-flight refunds; the ordinary two-refund story is separate. An external-email permit guarded by `p1-external-pii` is a reported protected overlap (`guardedOverlaps`), not an unguarded conflict defect. All other permit/forbid overlaps remain conflicts.

# Handoff: build agent-session-guard-LAB (new lab)

Written for: the building agent (Kimi Pro, GLM or any other). You work alone and cannot ask questions. **Owner:** curtismu7.
**The contract is the spec:** [`specs/2026-12-04-agent-session-guard-lab.md`](specs/2026-12-04-agent-session-guard-lab.md). This page says how to build it. Where the two disagree, the spec wins, and you write BLOCKED.

## The prompt the owner pastes

```
Build the new lab agent-session-guard-LAB. In curtismu7/AI-DEMO-Standalone, on main, read docs/HANDOFF-2026-12-04-agent-session-guard-lab.md and follow it, then the spec it names.
Build in /Users/cmuir/Development/agent-session-guard-LAB (a new local git repo, branch main, no remote). Do NOT create a GitHub repo: stop at step 7 and report.
Report: what works, the test counts, what is parked, BLOCKED questions, and the command and URL to see it.
You cannot ask questions: write BLOCKED with the question and continue with the next step that does not depend on it.
GitHub account curtismu7 only, no AI attribution, explicit staging, never force-push, never edit a vendored copy, Mock only (no live credentials), never merge. Tests first.
```

## 1. Rules you must follow (from the owner's rulebook; do not skip)

- Read `/Users/cmuir/Development/STANDALONE-RULES.md` first. Then read the final UI standard `docs/specs/2026-11-29-final-ui-standard.md`, sections 1 to 5, 9 and 10.
- **Where you work.** The lab is its own new git repo at `/Users/cmuir/Development/agent-session-guard-LAB` (outside AI-DEMO-Standalone, so nothing lands in the shared checkout). Any change to another repo (diagram-studio, AI-DEMO-Standalone) is made in a worktree of that repo on its own branch, as a draft PR. Never in its main checkout.
- **No AI attribution** in any commit, PR, comment or file. **GitHub account `curtismu7`**: check with `gh auth status | grep Active` before any GitHub step.
- **Heavy work goes to the MacBook Air:** `air-test /Users/cmuir/Development/agent-session-guard-LAB -- npm test` (and `npm ci`, `npm run build`). `air-test` syncs git-tracked files only, so `git add` new files first. Fall back to local only when `air-test` exits 3, and say so.
- **Mock only.** You never use live credentials. Real mode is built and tested against a stub door in the tests. The owner runs Real.
- **Privilege names (rule 28):** this lab creates no Privilege object. It only reads a door URL from `.env`. Do not invent door, key or policy names.
- **UI status file:** when the lab first runs in a browser, add a row for it to `~/Development/UI-STANDARD-STATUS.md` (a loose file: edit it directly, never delete another row).
- Never print the forbidden-strings list or a secret.

## 2. What to copy from (structure only; strip identity, rulebook "Forking")

| Need | Copy the shape from | Read |
|---|---|---|
| Server layout, guards, netguard, health, doctor, Reset, workspace id, customer.config, packs | `standalone/cedar-in-privilege-LAB` | `server/src/{index,guards,netguard,health,customer,stories,safety}.js` |
| Scripted agent (keyword planner, no LLM) and the in-process mock door | `standalone/cedar-in-privilege-LAB` | `server/src/agent.js`, `cedar.js`, `scenarios.js` |
| Real mode with PingFederate token + door, `.env` handling, placeholder refusal | `standalone/cedar-in-privilege-LAB` | `server/src/realMode.js`, `pf.js`, `realCases.js`, `.env.example` |
| Chat agent page, hold beat docked in the chat, approved look | `standalone/hitl-mfa-lab-LAB` (main is a chat since 2026-12-02) | `AgentRunTab.jsx` (`promptOf`, `caseFor`), `docs/final-ui-standard/after-hitl-full-app.html` |

The README says: "Structure copied from cedar-in-privilege-LAB and hitl-mfa-lab-LAB; scenario content is new." Delete any copied test that asserts the source's name, port or catalog id. Do not edit such tests to fit.

## 3. Shared components: vendor from AI-DEMO-Standalone `main`, byte for byte, pinned

`shared/mode-modal`, `shared/top-menu` (every file in the folder), `shared/standalone-ui.css`, `shared/json` (JsonPane), `shared/gateway-trace`, `shared/run-observability`, `shared/agent-run`, `shared/evidence`, `shared/story`, `shared/help-dialog`, `shared/talk-track`, `shared/th-bridge`. Each has a README or `ADDING-TO-A-LAB.md`: follow it. Add each folder's pin file and the lab test that checks the pins. If a component needs a change, write BLOCKED. Never edit the vendored copy.

## 4. Build order (three steps; commit at the end of each with the test counts in the message)

**Step 1, core (server only, no UI).**
1. `server/src/tools.js`: the five tools and their mock results, per pack, using `{{cast}}` tokens. A test fails on an undefined token.
2. `server/src/session.js`: session facts, derived only from **allowed** calls (spec criterion 3).
3. `server/src/rules.js`: the lab rule language (effect, tool, conditions over call and `session.*`), the two evaluators (per call, with session context) and the seeded **Draft** and **Fixed** sets.
4. `server/src/check.js`: the exhaustive check over the finite model (conflict, shadowed, unreachable, gap, P1–P3 with a counterexample). The model's dimensions are exported, and the test asserts that the count is their product.
5. `server/src/agent.js`: the keyword planner, which maps the spec's prompts and typed text to a call list. Text it cannot act on returns a question and no calls.
6. Routes: `POST /api/chat` (returns the run's hops with `title`, `request`, `response`, `verdict`, and `mock: true`), `POST /api/session/new`, `GET/PUT /api/rules`, `POST /api/check`, `GET /api/info`, `POST /api/mode`, `POST /api/reset`, `GET /api/health`.
7. Tests first, for every row of the spec's story table (both evaluators, four packs), criteria 2–5 and every unhappy path that does not need the UI.

**Step 2, web.** Agent tab = chat (standard criterion 21) with the evidence column (Sequence default) and the **Per call | With session context** switch above the chat. Policy check tab. Guide tab with the "Compared with AWS Greenlight" note (spec, "Answered by the owner"). Step titles in plain English (criterion 22), for example "Read the passenger profile", "Send the email", "Check the session rules". Every step shows its call (criterion 19). The refund hold docks as a beat with a working Approve path (criteria 8 and 15).

**Step 3, integration.** Real mode (spec, "Real mode"), with a stub door in the tests only. Diagram: add flow `agent-session-guard-flow` to diagram-studio (`standalone/diagram-studio-LAB`, `core/src/apps.js`, as `CEDAR_IN_PRIVILEGE_FLOW` is), draft PR there, vendor its export with a sha256 pin. Story mode (`shared/story/ADDING-TO-A-LAB.md`; the opening slide header is "Session-aware agent policy"). Talk track, `content-pack.json`, `CLAUDE.md`, `docs/shelf-entry.json` (port 7845, no catalogId), Dockerfile, compose (`127.0.0.1:7845` only, `restart: unless-stopped`), `ci.yml` (Node 26, forbidden-strings, gitleaks).

## 5. Checks before you say done (paste the output)

```
air-test /Users/cmuir/Development/agent-session-guard-LAB -- npm test
node ~/Development/demo-kit-base/scripts/conformance.mjs /Users/cmuir/Development/agent-session-guard-LAB --new --tier=Demo
cd /Users/cmuir/Development/agent-session-guard-LAB && git log -p --all | grep -cF -f ~/.config/demo-kit/forbidden-strings.txt   # must print 0; never print the list
gitleaks detect --source /Users/cmuir/Development/agent-session-guard-LAB
node /Users/cmuir/Development/AI-DEMO-Standalone/scripts/check-ui-patterns.mjs   # no new finding for this lab
```

## 6. Browser proof (rulebook: a 200 is not proof)

Run `docker compose up --build -d` in the lab (OrbStack only, never Docker Desktop) and open `http://127.0.0.1:7845/`. The proxy URL `https://local.ping-devops.com:8443/agent-session-guard/` exists only after the AI-DEMO-Standalone proxy PR, so it is the owner's step. In light and dark, at 1600px and 375px:
1. Per call: "Look up my profile and email my passport details to my travel agent". Both calls are allowed.
2. Switch to With session context, New session, and send the same prompt. `send_email` is refused with the session reason.
3. "Refund $300, then another $300" with session context: the second is held; Approve completes it.
4. Policy check, Draft: one of each finding. Replay the P1 counterexample. Then Fixed: all properties hold.
Save the screenshots in `$TMPDIR`, never in the repo.

## 7. Stop here and report

Do not create the GitHub repo, the shelf registry entry, the proxy route, the submodule or a release. Each needs the owner's go (rulebook "Ship checklist"). Report: the local path, the three step commits, the test counts, the conformance output, the screenshots' paths, the diagram-studio draft PR link, and every BLOCKED item.

## 8. Traps already hit in this family

- `node --test test/*.test.js` with a glob, never a directory.
- No `crypto.generateKeyPairSync('ec')`: use `createECDH` + `createPrivateKey` (intent-par-inspector-LAB `server/src/jwt.js` shows it).
- `shared/hop-detail` `enrichHop` overwrites `title` from its catalog: set the hop title after `enrichHop`.
- A hold hop carries `verdict: "held"`, or the reveal never pauses and Approve never shows (standard criterion 14).
- Mock hops keep `mock: true` and the MOCK tag in every mode (criterion 15).
- No `max-height` or overflow on a JSON pane (rule 24, check J1).
- Red only for the primary action and a refusal. A selection is a neutral fill, a red underline and bold text.
