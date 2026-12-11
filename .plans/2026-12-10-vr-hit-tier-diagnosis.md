# VR hit tiers: preserve the approved scoring policy

Status: source diagnosis and focused regressions complete; normal built-host observation pending.
Approval: C4 Dec10 source/unit/build-first assignment; preserve tiers, do not add Perfect.
Owner: C19; Coordinator pico/session-43415b9f-d800-4133-977e-393b093a76a8.
Bead: aerobeat-web-gameplay-b1h, claimed C19. Starting source main@746ecb2, clean.

## Result

1. Complete: traced actual supported VR scoring and normal host caption mapping. All real Flow contacts intentionally earn Great, early or late. The approved near category is Almost, not Good. Perfect does not exist in the public contract or rating vocabulary. No production policy or HUD change is justified.
2. Complete: proved public XR Boxing reachability with measured first-contact regressions in the existing boxing-collider-scoring script. Before-center punch gives Great/100; first post-center punch gives Good/50. The late case has no pre-center pose history. Both validate actual immutable judgement, timing offset, score partition and exactly-once behavior. No injected tiers.
3. Complete: parent final npmtest and git diff --check PASS (all4 gates,21unit scripts and public integration). Six earlier focused gameplay checks also passed. README clarifies XR policy and removes an old contradictory Flow Grid admission sentence; current retirement rejection remains unchanged.
4. Ready for normal-host QA: commit/push source tests/docs, then C4/467 observe known-late Boxing contact -> native good -> visible Good in the exact normal build. Source tests are not a captured headset session or full hosted build.

Detailed diagnosis, approved decision references, exact execution path and test results: `.plans/2026-12-10-vr-hit-tier-diagnosis-findings.md`.

## Normal-host evidence and remaining gap

Read-only current host maps Great/Good/Almost/Miss directly, without XR override. Existing hosted-gameplay-hud suite:26PASS/3FAIL. Caption and VR/2D paths pass; three teardown fixtures omit releaseMemorySongFamily. That suite is not green, and these fixtures were not changed by C19. A real built Boxing late-hit-to-caption observation remains necessary before accepting the exact human complaint as resolved.

C4 owns the approved test window; latest goal167 explicitly disallows Pico browser. Parent discovered this newer native-goal restriction after launching two local renderer checks, attempted cancellation and stopped further browser work. Neither check passed, and no built/installed acceptance is claimed. No hardware claim or deployment.

Related renderer shadow repair is tracked independently in aerobeat-web-renderer-1vh and its own plan. Common platform/360 preview belong to f68; C19 provided read-only footprint/API semantics and makes no platform edits.
