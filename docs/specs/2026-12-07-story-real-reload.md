# Story reload in Real spec

**Status:** implemented   **Owner:** Curtis Muir

## Goal
Never start the saved interactive Story in Real, because Story requires Mock.

## Acceptance criteria
1. Given `/api/info` reports Real and the saved view is Story, app restore turns Story off through the existing `toggleStory(false)` path, clears the saved preference, and leaves page mode Real without a mode-switch POST.
2. Both responsive Story controls show Demo and the Real mode notice is not suppressed once the initial information has loaded.
3. Without the production restore guard, the browser-component regression test fails on Story remaining persisted; with the guard it passes.
4. Manual Story entry while Real is active keeps the existing switch-to-Mock behavior and simulated-Mock notice.

## Unhappy paths
- Story entry is ignored while `/api/info` is pending or failed because Story must not bypass the explicit Real-to-Mock switch with an unknown mode. Both controls return to Demo; a second click after Real resolves still follows the explicit switch.
- The Real restore effect exits a saved Story and clears its preference; Story mounts only for confirmed Mock, never while unknown or in Real. No passive mode-switch POST occurs.
- Restoring Story in Mock does not clear it or issue a mode-switch POST.
- If `/api/info` fails, the rejected Story request clears the saved preference, returns both controls to Demo and leaves Story unmounted. Mode controls remain usable; the app never infers Real from a failure.
- A rejected Story request does not unfold `AgentColumn` or close `FullScreen`. The app dispatches `story:started` only once it can start Story; the local provisional components listen for that event rather than the provisional `story:view` request.
- A newer explicit Demo or direct mode choice invalidates a pending Story entry and clears a Story still restored from storage while information is loading. A queued Story replay belongs to its latest explicit intent even when browser storage is blocked. Its late response cannot mount Story, restore the Story-only notice, overwrite that Demo choice, change the newer selected mode or reset its session, unfold the agent or close full-screen mode. A Story → Demo → Story sequence hands the latest choice the completed Mock switch after the old request ends; it never mounts Story while the source is Real or unknown. A failed queued Story switch leaves no stale error when the queued choice has already been superseded. Story selected while any direct mode choice is outstanding waits for its response; even a direct choice superseded by Story may confirm a different server mode, so Story must then issue its own Mock switch rather than mount against an older confirmed client source.
- Real evidence uses shared verdicts (`ok`/`deny`/`error`), lists only successful grants as tokens, and labels unreachable upstream hops as not reached.

## Out of scope
Live Real calls or tenant inspection; changing vendored Story/TopMenu code; changing manual Story entry, other UI, doors, environment names, or deployment. The alternative automatic reload-to-Mock switch is not used because it changes the Real page configuration on a passive reload.

## Protected / must not break
`enterStory`'s existing switch and failure handling; default Demo behaviour; existing Real wiring and its stub-door tests.

## Verification plan
Add the regression test first and run it red; make the minimal App restore change and run it green. Run full tests, production build and static/pin checks; request independent review of the committed diff. No live Real run or deployment is authorized.
