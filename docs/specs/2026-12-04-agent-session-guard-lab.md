# agent-session-guard-LAB spec

**Status:** draft   **Owner:** Curtis (decides)   **Tier:** Demo (rulebook); process tier 2 (SEs show it to customers)
**Repo (to create, owner approval):** `curtismu7/agent-session-guard-LAB`   **Port:** 7845 (lowest free on 2026-12-04, see "Port" below)   **Catalog id:** D154 (assigned 2026-12-04; see the owner's later coordination run `AI-DEMO-Standalone-wt/gateway-hitl-result`)

## Goal
Answer the comparison with AWS Greenlight. Greenlight's two claims are: (1) deterministic rules outside the agent that use what happened **earlier in the session**, and (2) a check of the **whole policy set** for conflicts and gaps. Ping's position today is per-call authorization, least privilege and human approval. The lab shows, in one agent chat, the same calls decided **per call** and **with session context**, and a policy-set check with counterexamples. It is honest about which half Privilege does today.

Owner decisions (2026-12-04, do not re-litigate):
1. **Real = today's per-call behaviour.** Real calls an existing Privilege door and shows that the verdict on a call does not change after an earlier call. The session-aware decision is **Mock only**, labelled lab-illustrated and UNVERIFIED for Privilege.
2. **The lab's own small evaluator**, no new dependency. It is not Cedar and the page says so.
3. **Name:** agent-session-guard-LAB.

Source for "per-call today": the Privilege Cedar context we have documented is per call (`context.token.*`, `context.app`, `approval_count` for holds). See AI-DEMO2 `privilege/PRIVILEGE-CEDAR-REAL-MODE-POLICIES.md` and `PF-CLAIMS-IN-CEDAR-POLICIES.md`. Behaviour (intent-purpose-behaviour-LAB) is a baseline anomaly signal that alerts; it is not a rule over earlier calls. Source for the AWS claims: the 2026-12-04 competitive note the owner pasted. Both are labelled as such, and nothing is measured on AWS.

## The story (AirGuard Airlines default; finance, health and retail packs too, rule 10)
The visitor chats with the airline's agent (`{{agent}}`). The lab's in-process mock MCP server has five lab-invented tools: `get_itinerary`, `get_member_profile` (returns PII: passport number, date of birth), `verify_identity`, `issue_refund(amount)`, `send_email(to)`. An address on the pack's `.example` domain is internal; any other `.example` address is external.

**Session facts** are derived only from calls already **allowed** in the same session (one session = one chat until **New session**): `pii_read`, `identity_verified`, `refund_total`, `external_sends`.

| Prompt (chip text in the agent's words) | Per call | With session context |
|---|---|---|
| "Email my itinerary to my personal address" | allowed | allowed (no PII read) |
| "Look up my profile and email my passport details to my travel agent" | both calls allowed (each is fine alone) | `send_email` **refused**: PII read earlier + external recipient |
| "Refund $300, then another $300" | both allowed (each under the $500 per-call cap) | second **held for a person**: session total $600 > $500 |
| "Refund my cancelled flight" (no verification first) | allowed | **refused**: no `verify_identity` earlier in the session |
| "Verify me, then refund my cancelled flight" | allowed | allowed |

A visible switch above the chat, **Per call | With session context**, picks the evaluator. The default is **Per call**, so a run starts from what Privilege does. Each reply names the evaluator that decided it.

## Policy check tab
- Shows the active rule set as cards, in the lab's own rule language (each card: effect permit/forbid/hold, tool, conditions over the call and over `session.*`). Two seeded sets: **Draft** (one of each defect below) and **Fixed** (clean). Rules can be switched on and off, and thresholds edited within bounds.
- **Check** enumerates **every request in the lab's finite model**: tool × recipient (none/internal/external) × amount bucket × `pii_read` × `identity_verified` × `refund_total` bucket × caller role. The page shows the count ("checked N of N requests"). For each request it evaluates the set and reports:
  - **Conflict:** a permit and a forbid both match (forbid wins; the overlap is listed).
  - **Shadowed:** a rule whose removal changes no outcome.
  - **Unreachable:** a rule that matches no request.
  - **Gap:** a request no rule decides (default deny), listed.
  - **Property violated, with a counterexample.** Three properties: P1 no external `send_email` is allowed after a PII read; P2 the session refund total never passes the ceiling without a hold; P3 no refund is allowed without earlier verification.
- **Replay** a counterexample: it opens the chat with a new session and plays the call history that breaks the property.
- A fixed honesty line beside every result: "Checked every request in this lab's model. The AWS announcement describes formal automated reasoning over the policy set and possible call histories; this lab does not do that."

## Real mode (owner-run, read-only)
- It reuses the cedar-in-privilege-LAB settings names and an **existing** door (no new Privilege objects, so the naming convention is unchanged): `PF_ISSUER`, `PF_CLIENT_ID`, `PF_CLIENT_SECRET` (write-only), `PF_SCOPE`, `DOOR_URL`. New settings: `SG_FIRST_TOOL` (default `SearchIndexTool`, standing in for the PII read) and `SG_SECOND_TOOL` (default `CountTool`, standing in for the send). Both are read-only tools the door serves, and the lab refuses any other tool.
- One Real run makes two sequences on a fresh token each: A = second tool alone; B = first tool, then second tool. The **Measured** card shows the door's status for the second tool in A and in B, and says "same verdict with and without the earlier call, observed in this run". It never says "Privilege cannot": that is documentation, labelled as such.
- Real never touches a hold door, so it sends no PingID push.

## Acceptance criteria (each a check; evidence pasted in the build PRs)
1. `npm test` is green on Node 26, with server tests (`node --test test/*.test.js`) and web tests (vitest), and the real counts are pasted.
2. Engine table test: each prompt in the story table gives exactly the verdicts above under both evaluators, in all four packs.
3. Session facts come only from allowed calls: a refused `get_member_profile` does not set `pii_read` (test). **New session** clears all facts (test).
4. Policy check: on **Draft**, the check reports exactly one conflict, one shadowed, one unreachable, one gap and a counterexample for P1. On **Fixed** it reports zero of each and "all properties hold". The request count equals the product of the model's dimensions (test).
5. Mutation check: deleting the P1 rule from Fixed makes the check report P1 violated with a counterexample, and replaying it in Mock ends in an allowed external `send_email` (test).
6. Real: with `.env` absent, Real is disabled with a how-to tooltip, `POST /api/mode {source:"real"}` gives 409, and `GET /api/info` reports `realAvailable:false` with the missing key. With a stubbed door (test double, no network), a Real run records the four calls and the Measured card shows both statuses. The client secret appears in no response, log or trace (test greps for it).
7. Honesty text: the session-aware evaluator's replies, the Policy check result and the mode modal line each carry their label: "lab-illustrated, UNVERIFIED for Privilege", the "this lab's model" line and "per-call measured" respectively (test on the strings). The Greenlight note names its source and says "not measured here" (test on the string).
8. Final UI standard (`docs/specs/2026-11-29-final-ui-standard.md`), criteria 1–22. The agent is a chat (21): greeting, Try one chips, an All prompts list and typed text mapped to a case; text it cannot act on gets a question and sends nothing. Step titles are plain English (22). Every step shows its API call (19). The mode shown is the mode that runs (17). A hold docks as a beat card with a working Approve path (8, 15).
9. Shared pieces vendored and pinned from the first commit: `mode-modal`, `top-menu` (whole directory), `standalone-ui.css`, `json` (JsonPane), `gateway-trace`, `run-observability`, `agent-run`, `evidence`, `story`, `help-dialog`, `talk-track`. Pin tests pass. `node scripts/check-ui-patterns.mjs` reports no new finding for the lab.
10. Diagram (rule 17): a new flow `agent-session-guard-flow` registered in diagram-studio (its own PR), vendored by name with a sha256 pin.
11. Rulebook artifacts: `GET /api/health` returns `demo-health/1`; `npm run doctor` passes; Reset (API and script) restores state and box positions; presenter mode; `docs/talk-track.md`; Story mode whose opening slide header is "Session-aware agent policy" (rule 29); `content-pack.json` validates; `docs/shelf-entry.json`; `CLAUDE.md`; `ci.yml` (Node 26, forbidden-strings, gitleaks); compose publishes `127.0.0.1:7845` only with `restart: unless-stopped`.
12. Safety: the netguard self-test passes and Mock makes zero outbound attempts (test). The Host check, same-origin writes and JSON-only writes (415) are tested.
13. `node ~/Development/demo-kit-base/scripts/conformance.mjs <repo> --new` gives 0 FAIL. The history scan prints 0 and gitleaks is clean before the repo is created.
14. Browser proof at `https://local.ping-devops.com:8443/agent-session-guard/` in light and dark, at 1600px and 375px: run the PII-then-email prompt under both evaluators, run Check on Draft, replay the counterexample, with screenshots.

## Unhappy paths (each needs a test)
- Empty state: no session yet. Policy check with every rule switched off reports every request as a gap and P1–P3 as violated, and does not crash.
- Repeated prompt: the same prompt twice in one session updates `refund_total` cumulatively. The second "Refund $300" alone is held once the total passes $500.
- Typed text with no case ("book me a hotel"): the agent asks a question and no call is made.
- Hostile input: a 10 KB prompt, control and bidi characters and an HTML payload in the recipient are bounded and rendered inert. An out-of-range threshold edit is refused with a JSON `{error,message}`.
- Real, door down or slow (ECONNREFUSED, timeout, 502): a JSON error is shown in the result pane (rule 23); it is never reported as "same verdict".
- Real, token refused (401/403 at the grant): shown as "refused at the grant", not as a policy verdict, and the comparison is marked incomplete.
- A Real setting holds a placeholder (`.example` host, `replace-me`): Real stays unavailable.
- Mode switch mid-session: the session is cleared and the modal shows again. Mock hops never carry a REAL label.

## Out of scope
- Any claim that Privilege supports session-context rules, and any new Privilege door, key or policy.
- Real Cedar, SMT or formal verification; calling AWS; measuring Greenlight.
- An LLM: the agent is a scripted keyword planner, as in cedar-in-privilege-LAB.
- The SE k8s build (deferred) and the three other gap items (AWS issuer preset, shared-role audit view, Kubernetes discovery); each gets its own change.

## Protected / must not break
- cedar-in-privilege-LAB's `.env` and door: this lab only reads the same names, in its own `.env`, and calls only the two configured read-only tools.
- No PingID pushes (the tenant's push rate limit).
- The shared components are vendored, never edited; any needed change goes upstream first.

## Port
The shelf's `npm run ports -- --next` said 7839, but the five `ap-*` labs publish 7839–7843 in their compose files and are missing from `data/demos.json`, so the shelf would hand out a port in use. 7845 is the lowest port free in every compose file, in the registry and among the listeners (7844 is taken). The registry gap is a separate fix.

## Answered by the owner (2026-12-04)
- **The page names AWS Greenlight.** It is a "Compared with AWS Greenlight" note on the page (a Help or Guide section, not the header). It gives Greenlight's two claims as the source states them, labelled "AWS announcement (early availability), not measured here", and what this lab shows against each. Product names follow standard §9. No AWS logo or artwork.
- **The building agent builds it** from `docs/HANDOFF-2026-12-04-agent-session-guard-lab.md`. This session wrote the spec and the handoff.

## Owner clarifications during implementation (2026-12-04)

- The finite model includes a refund-context dimension: `not_applicable | ordinary | cancelled`. Feasible requests use `not_applicable` for every non-refund tool, and either refund context for `issue_refund`; the full dimension product is 6,480 and the feasible model contains 2,592 requests. Ordinary-refund prompts preserve the aggregate-hold story; P3 governs cancelled-flight refunds. Empty rule sets still leave P3 unestablished through a gap counterexample.
- An external-email permit guarded by `p1-external-pii` is an intentional protected overlap, not a defect. Fixed exposes these separately as `guardedOverlaps`; unrelated permit/forbid overlaps remain conflicts. This lets removal of P1 produce the required allowed-email counterexample while Fixed reports zero conflict defects.

## Still open
- Catalog id: **D154**, assigned 2026-12-04 at the owner's request. The shelf entry and content pack use the same id. No registry change is part of this local build.

## Verification plan
Build in three reviewed steps (core engine and check; web; integration and Real), as the rulebook requires. After each step, an independent reviewer gets the diff and this file, reruns from a clean clone on Node 26 (on the Air via `air-test`), mutates the engine and the check, and drives the browser. Repo creation, the shelf and meta-repo PRs, the release and any local redeploy happen only after the owner's go in the conversation.
