# Story reload in Real spec

**Status:** draft   **Owner:** Curtis Muir

## Goal
Never start the saved interactive Story in Real, because Story requires Mock.

## Acceptance criteria
1. Given `/api/info` reports Real and the saved view is Story, app restore uses the same Mock-switch path as `enterStory`, then retains Story and shows the simulated-Mock notice.
2. The restore issues `POST /api/mode` with `{source: "mock"}`. Story does not mount until the successful switch changes the page mode to Mock.
3. Without the production restore behavior, the browser-component regression test fails because no Mock switch occurs; with it the test passes.
4. Manual Story entry while Real is active keeps the existing switch-to-Mock behavior and simulated-Mock notice.

## Unhappy paths
- Until `/api/info` identifies the page mode, rendering suppresses the untrusted initial Story rather than starting its controls against an unknown mode.
- If the Mock switch fails, restore returns to Demo, clears the saved Story preference, and shows the API error without claiming Mock. The main application is inert while that switch is pending.
- If the user chooses Demo while a restore is pending, a completed switch leaves Demo in the same Mock session, retaining its returned session revision and without issuing a Reset or another mode switch. An unmounted App discards completion state and storage writes; Reset's own Mock behavior is unchanged.
- Restoring Story in Mock does not clear it or issue a mode-switch POST. The mode controls remain disabled in Story, preventing a return to Real while Story runs.

## Out of scope
Live Real calls or tenant inspection; changing vendored Story/TopMenu code; changing manual Story entry, other UI, doors, environment names, or deployment. The alternative of turning Story off on passive reload is not used; the owner-approved behavior is to switch to Mock like manual Story entry.

## Protected / must not break
`enterStory`'s existing switch and failure handling; default Demo behaviour; existing Real wiring and its stub-door tests.

## Verification plan
Add the regression test first and run it red; make the minimal App restore change and run it green. Run full tests, production build and static/pin checks; request independent review of the committed diff. No live Real run or deployment is authorized.
