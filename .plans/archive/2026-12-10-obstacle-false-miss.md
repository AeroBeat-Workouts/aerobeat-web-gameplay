# P0: Boxing obstacle false Miss

Status: source implementation and validation complete; ready for normal-build integration QA.
Approval: C4 assignment from Derrick's installed0.1.4 test, Dec10.
Owner: C19; Coordinator pico/session-43415b9f-d800-4133-977e-393b093a76a8.
Bead: aerobeat-web-gameplay-hhe. Starting source: main@10b294c, clean.
Goal rounds: Maximum safe integer.

## Result

1. Complete: verified the cause through the public coordinator. A continuously avoided weave_right also received a note Miss at1250ms with wrong_collider. The dedicated obstacle outcome was already avoided.
2. Complete: exclude squat/weave intervals from Boxing note finalization regardless of the obstacles switch. Keep actual avoided/contact/unevaluated outcomes; do not invent obstacle hits. Completion accounting includes both Flow wall and bomb hazard IDs in its event union.
3. Complete: added42 public coordinator/rating regression cases, corrected existing vignette expectations, and ran the complete repository suite successfully.
4. Complete: updated affected README and normal test wiring. Source is ready to commit/push and hand off; the Bead and Coordinator report record the final source pin and upstream verification.

## Diagnosis and policy

Observed failure: Derrick saw clean Boxing dodges produce Miss and Athlete Level drops in0.1.4. Before this repair, `node scripts/validate-obstacle-rating-completion.js` reproduced an avoided obstacle plus a note judgement `{result:miss,tier:miss,diagnostics:wrong_collider,committedTimelinePositionMs:1250}` and exited1.

Expected behavior: obstacle intervals finish through their dedicated collision outcomes, not the note judge. They must not create false note misses or synthetic hits.

Causal path: advance -> evaluateBoxingColliderNotes -> finalizeBoxingColliderEvents treated enabled squat/weave as expired notes -> recordJudgementAt miss. Separately, evaluateBoxingObstacles finalized actual continuous nose coverage. The normal assembly's athlete-adaptive collector consumed the false note Miss as weight0. It also consumes an actual Boxing contact as one wall0, so the bug could double-penalize real contact.

Minimal repair: skip squat/weave unconditionally in the Boxing note finalizer. Preserve the obstacle evaluator and actual contact policy. Nose geometry and the rating curve are not causes of the confirmed failure: the actual outcome was already avoided, and miss0 is the documented rating input. There were no earlier product fixes in this assignment.

Boxing contact still has no gameplay score/combo consequence, but the normal host maps it to one wall rating penalty. Clean dodges and unevaluated tracking add no rating input. Flow collider contact keeps its existing score/combo consequence and one wall rating input; avoidance adds none. No host collector or rating-curve change is needed for the supported modes.

The actual supported IDs are boxing_collider_v1, boxing_collider_vr_v1, boxing_collider_knee_v1 and flow_colliders_v1. Classic Flow Grid is intentionally retired: the existing validate-gameplay-session.js742–745 rejects flow_grid_v2; v1 is also publicly rejected. This repair protects that rejection rather than re-enabling an unsupported mode. Retained classic internal code is not claimed as a newly tested runtime path.

Audio EOF remains authoritative. Resolved events alone cannot finish a song, and an actual ended audio clock must not wait for an invalid future chart note beyond its duration. normalizeClock marks ended only while not playing; no test claims to activate the later playing-and-ended event-count guard. The outcome union now includes Flow wall IDs for accurate bookkeeping without changing EOF behavior.

## Validation

- Final `npm test && git diff --check`: exit0. All4 scaffold gates, all21 unit validation scripts and the actual public-module integration script passed.
- New `scripts/validate-obstacle-rating-completion.js`:42/42 PASS. Two retired Flow rejection cases;18 Boxing ruleset/type/dodge-contact cases;2 Flow collider dodge-contact cases;4 each mixed pending-note/real EOF, disabled and missing-nose cases;8 countable rating-section cases.
- Rating cases drive six actual measured note hits through the coordinator and real sectionResult/updateRating. Clean dodges preserve the exact six-note control rating. Real Boxing or Flow contact adds exactly one wall0: seven inputs, lower R than the clean control. The feed fixture matches inspected normal host athlete-adaptive.js199–217; it does not execute that collector.
- Existing `scripts/validate-boxing-vignette-contact.js`: PASS. Contact alone creates no note judgement or note score partition. Two real notes plus two avoided obstacles complete once each at real EOF.
- Existing normal assembly `node --test --test-reporter=spec test/athlete-adaptive.test.js`:28/28 PASS. No assembly source edits.
- First full-suite attempt exposed an old vignette expectation relying on the false Miss's score partition; corrected. A later draft incorrectly expected a naturally hit pending note to miss; corrected to assert its actual measured hit. These were regression-fixture corrections, not new product defects.
- No counterfactual removal run; the focused baseline already failed before the production fix.

## Evidence scope and handoff

Owning C19 acceptance rows: boxing-obstacle-rating and flow-obstacle-rating-completion. Preserve historical required rows. Evidence here is source/public-module boundary only. No visual geometry/UI changes or golden updates; screenshots N/A at this boundary.

No browser, headset, server, hardware claim, release or public deployment was started. This does not prove the installed0.1.4 host or a new normal build. Next C4 integration check: consume the pushed gameplay pin in the normal build, run VR Boxing clean squat/weave and actual-contact journeys with Auto difficulty, confirm no false Miss/rating drop, and verify Flow contact/dodge. Keep installed acceptance open until that run.

Bounded worker3c5fd782 owned only the new regression script. Its extra QA child's findings were collected and corrected; no delegates or background jobs remain after final validation collection. Preserve the single-world scene, all collision geometry, judgement safety and unrelated source owners.
