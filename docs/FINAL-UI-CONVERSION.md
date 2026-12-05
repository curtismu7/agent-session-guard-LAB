# Final UI conversion: agent-session-guard-LAB

Date: 2026-12-04–05
Standard: `docs/specs/2026-11-29-final-ui-standard.md` in AI-DEMO-Standalone. Shared source snapshot: `dc352f7409783e90941b6eceb981b8786efb285f`, except the provisional files explicitly listed below.
Classification: agent run **scripted chat** · story packs **airlines / finance / health / retail, airline default** · Story overlay **yes** · recorded take **no**.
State: **CONVERTED LOCALLY, WITH BLOCKED CANONICAL INTEGRATION ITEMS BELOW.** This record is not publication, merge or deployment authorization. There is no remote repository for this lab.

- [x] **1–2 — One shared palette and pinned packages.** TopMenu (whole directory), ModeModal, agent-run, evidence, diagram-kit, GatewayTrace, JsonPane, Story, HelpDialog, TalkTrackDialog, run-observability and `standalone-ui.css` are present with integrity pins. The ordinary shared copy comes from `dc352f7409783e90941b6eceb981b8786efb285f`. `npm test` exercises the pin checks; the meta report confirms the package pins are present in canonical history. That does not make the explicitly provisional file deltas canonical.
- [x] **3 — Header and responsive layout.** The shared TopMenu supplies Mock/Real, vertical, Present, Talk track, Help, View/theme/text size, version, Reset and the app-supplied Story and section controls. The compact menu repeats navigation and Story controls. App-owned target resolution selects the visible, positive-size control across those responsive copies, and the two Story toggles stay synchronized on entry and exit. Layout and typography corrections are confined to app-owned `app.css`; pinned files were not edited for those corrections.
- [x] **4 — Honest mode modal.** Mock is the Offline default and identifies simulated calls and the lab-illustrated, UNVERIFIED session evaluator. Real states that only per-call read-only behavior is measured. With no owner settings, Real is disabled with key names and owner instructions. The mode shown is the mode that runs. Story suppresses the modal and always describes its own simulated Mock evidence, including when the previously selected workspace mode was Real.
- [x] **5 — Agent run and evidence.** The first tab is a scripted chat with greeting, Try one chips, All prompts and bounded typed input. Unknown text receives a question and sends no call. Every hop has its exact simulated request/response and an evidence view (Sequence, Movie reel or Topology). Refund holds dock in a working approval card. Approving preserves run identity, both original calls, facts, pack, evaluator, checked policy and original event timestamps; new person/resume events append rather than rewriting the old evidence rows. Run observability distinguishes simulated Mock events from observed Real responses and not-logged lanes.
- [x] **6 — Story.** All eleven bubbles plus opening/closing slides derive from `video/captions.md`. Runs wait for completed evidence and the held approval card; frame waits have a fifteen-second cap. Failed runs and Reset stop success wording and clear live proof. A visible responsive target is selected, rather than a hidden duplicate. Story does not switch workspace mode or contact Real. No shared engine, overlay or StoryBar source was edited for the app's event or target integration.
- [x] **7 — Product names and honesty.** The UI uses PingOne Privilege for the owner-run existing-door configuration. The lab evaluator is not Cedar, not SMT and not formal verification; session behavior is lab-illustrated and UNVERIFIED. The AWS Greenlight material is labelled as an owner-provided announcement and not measured here. Mock run records and logs never acquire a Real label.
- [x] **8 — Airline default.** The default vertical is `airlines`, using fictional AirGuard Airlines. Finance, health and retail packs provide the same evaluator story without implying a product capability.
- [x] **9 — Browser and test evidence.** Direct-loopback production checks use the Docker image at `http://127.0.0.1:7845/`; the proxy URL in acceptance criterion 14 is intentionally not registered. Fresh counts and screenshot inspection are recorded after the final gate below. All Real development uses in-process loopback stub doors, never live tenant configuration, credentials or new Privilege objects.
- [x] **10 — Documentation and artifacts.** README, specification, talk track, content pack, shelf-entry draft, compose, CI and this conversion record stay aligned. D154, the shelf-entry draft and diagram integration are local only. The content pack is checked by the vendored conformance gate.
- [x] **11 — Local gates.** Node `v26.8.2` runs locally because the Air is unavailable; no Air retry was attempted. No test assertion or fixture contract was weakened to obtain a pass. The final full suite, production build, Docker health/Reset, doctor, conformance, pin and safety results are summarized below only when rerun on the repaired tree.

## Provisional shared-file deltas — blocked on canonical sources

The following files differ from the advertised common snapshot or carry an as-built local pin. They are not silently described as byte-for-byte canonical. Each needs a reviewed, merged upstream change followed by re-vendoring before this lab is fully unblocked.

1. **`web/src/agent-run/TopologyView.jsx`:** excludes unrelated fallback graph synthesis so the registered diagram flow owns graph nodes. Product coverage requires the topology-specific behavior; the local pin asserts the exact as-built bytes, not canonical equality. Wait for a merged shared agent-run change, then re-vendor the directory and its pin.
2. **`web/src/story/overlay.js` placement support:** retains the locally verified supported Story placement behavior described in the implementation handoff. Wait for the corresponding reviewed and merged canonical Story change, then re-vendor and rerun Story and browser proofs. No further app correction is hidden in this file.
3. **`web/src/agent-run/fullScreen.test.jsx`:** uses a whitespace-tolerant jsdom assertion matching the unmerged `fix/story-jsdom-cssom` work. It must be replaced from the canonical source after that source lands; it is not evidence of a newly canonical test. The app behavior itself is covered independently.

The source-level changes must be reviewed in their own repositories. Current local `fix/topology-derived-graph-nodes` work is not a merged canonical source and does not satisfy this requirement.

## Remaining checks and explicit limitations

- `AI-DEMO-Standalone/scripts/check-css.sh` reports one enforced finding: `web/src/run-observability/run-observability.css:86`, the pinned `.ro-chain-missing` italic. The app-owned override renders normal text; it does **not** make the source-level scan green. An upstream source fix and re-vendor are required instead of editing the pinned file or excluding the scan.
- `check-ui-patterns.mjs` has **0 enforced failures**: Policy and Measured are clean; Agent is advisory for **P9, T5 and S1**. The shared AgentColumn owns the single primary Send button; the other two findings arise from pinned Story/observability CSS. Local correction CSS does not erase the scan's source provenance.
- The diagram `agent-session-guard-flow` is integrated from `diagram-studio-LAB` draft PR **curtismu7/diagram-studio-LAB#45**. Independent approval, green CI, merge and re-vendoring remain pending; no further diagram PR operation is part of this local delivery.
- `docs/shelf-entry.json` is deliberately unregistered. Shelf-link validation consequently reports missing link/route/compose. No proxy, shelf, submodule, repository, release or live deployment work is authorized here.
- Acceptance criterion 14 at `https://local.ping-devops.com:8443/agent-session-guard/` remains owner-dependent. The equivalent direct-loopback proof does not claim completion of that proxy-specific criterion.
- Chromium is the exercised browser engine. This is not a manual screen-reader or cross-browser audit. No Real tenant, hosted Story or release CI run has occurred.

## Final verification and independent review

Reviewed head (before this evidence-only amendment): `b27e1df4a7055eb570f5a5e6391fc6700b4c24e7`. The code and tests at this head were independently approved for both the complete web diff (`ee91f31..HEAD -- web`) and the integration diff (`afce3d8..HEAD`). This final amendment updates this evidence record only; it does not change the approved implementation or tests.

### Automated gate — Node `v26.8.2`, local

- `npm test`: **56/56 server tests** and **716/716 web tests across 35/35 files**, zero failures.
- `npm run build`: exit 0, **538 modules transformed**. Vite retains the non-blocking chunk-size advisory.
- Both independent reviewers reproduced the above counts and build on `b27e1df`; the web reviewer additionally ran **36/36 focused tests across seven files** and **2/2 pin tests**. The integration reviewer reproduced the queued-Real regression as **1/1**.
- New-session/unmount regression: valid fail-before evidence at `asg-unmounted-red-configured.log` (`expected 2 to be 6`) and pass-after evidence at `asg-unmounted-green-configured.log`.
- Queued Real regression: the red control removes **both** pre-call Real guards, because the generation guard alone already rejects the mode change. `asg-queued-red-both-guards-v2.log` fails on the assertion `4 !== 2`; the restored implementation passes in `asg-queued-green-valid.log`. The first workspace still makes exactly two grants and three door calls; the switched workspace makes none and stores no run/observability evidence.
- No fail-before claim is made for Story wiring or the cross-workspace Real behavior: the earlier Story control looped until terminated and the queue-disabled Real control still passed.

### Runtime, product and safety evidence

- Docker rebuilt from `b27e1df`; the container became **healthy**, publishes only `127.0.0.1:7845`, and `POST /api/reset` returned a cleared workspace with both observability records null and `sessionRevision: 1`.
- Direct-loopback Chromium production proof: **10 checks passed** in `asg-browser-final-head.log`, covering Mock execution, held-refund approval and continuation, keyboard dialog closure, all **2,592** feasible requests and the threshold, Story suppression of the mode modal, desktop/mobile light/dark layouts and zero page errors. Screenshots were opened and inspected from `asg-browser-final/`; none is in the repository.
- Supplemental probe: **13 checks passed** in `asg-final-races-v14.log`, covering persisted Story entry/exit, stale-chat suppression after New session, failed-New-session recovery, stale policy-check suppression after edit, edited-policy replay with the disabled P1 snapshot and resulting allowed `email-external` hop, mobile Story/Reset/menu behavior, and zero page errors or horizontal overflow. The viewport assertion uses the fixed Story control's bounding box, not its full-page screenshot coordinates.
- Dedicated production unmount/navigation probe passed (`asg-unmount-navigation-browser-v7.log`): after policy revision **4**, the legitimate remount session reached revision **6** and chat sent **6**; the older unmounted request did not roll App back. The probe records five New-session responses and no page errors.
- `npm run doctor`: **all checks PASS**. `scripts/conformance-ci.sh`: **24 PASS, 0 FAIL, 1 advisory** (deferred k8s manifests). Stylesheet, Story and run-observability pins match their local pins; the ordinary stylesheet also matches the canonical copy.
- Local forbidden-string scan: **0 history hits and 0 tree files**. Attribution checks: **0 tracked files and 0 commits** with a credit. Gitleaks scanned all local history refs (**5 commits including the two stash commits**) and reported **no leaks**.
- `check-ui-patterns.mjs`: no enforced failure; Agent remains advisory for P9, T5 and S1 as described above. The inherited italic remains the one enforced CSS failure described above.
- Local `main` contains exactly three commits: `ee91f31` (core), `afce3d8` (web), and the integration/evidence head. There is no remote. No repository, shelf/proxy/submodule registration, publication, release, live tenant call or new Privilege object was performed.

### Review-evidence limitations

The independent code approvals apply to `b27e1df`; a documentation-only final head carries their substantive review but not a fictional approval of a hash they never saw. Acceptance criterion 14, canonical Story/topology integration and the diagram PR remain open exactly as listed above.
