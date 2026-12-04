# Authored Mixed mode in the real coordinator

Status: source and browser SDK checks pass; ready for C19's merge after Infinite. Not assembled, installed or released.
Owner: Mixed/Direction Lead, session-71ffe928-8498-46be-9215-f39fd4eb9f07.
Assembly Bead: aerobeat-web-assembly-vzbl.1, parent vzbl.
Base: gameplay49c1c242f9250cfb2c4052e8bde8eecf849e1620 in .mixed-mode-runtime.

## Current action and approval

Coordinator43415 approved this isolated non-UI patch at19:38. Do not edit C19's shared worktree, Boxing collision, assembly projection, UI or live build. Tell C19 the session-coordinator.js hunks before edits. His merge remains after Infinite. Derrick's cue design is a separate gate and is not approved for runtime UI.

Add configureAuthoredModePlan({plan,flowConfiguration,boxingConfiguration,equipmentConfigIdentities:{flow,boxing}},options?) before the run. Prebind both existing canonical equipment identity records: a clock jump can skip an entire mode, but its real expired notes must still receive the correct score partition without invented identity or deferred misses. Consume the existing deterministic planner's Mixed output, not a runtime detector. The authoritative audio clock alone selects the baked mode. Preserve calibration, existing earned judgements and each mode's scoring identity. Reset incompatible motion history at a real mode cut. Ordinary configureContent and same-mode applyLiveChartSwap retain their existing behavior; do not relax the latter's restrictions.

The two existing content configurations are normalized before committing. Bind the selected chronological segments to their own immutable event truth/settings. Repeated mode visits must retain that mode's run-locked equipment identity. Seek/restart reconstruct the authored mode deterministically using the existing seek/reset truth semantics. Do not consume an outgoing pose as incoming equipment or count a mode change as a new measured sample. Invalid frames must not partially commit a transition.

## Work and checks

1. Implement the additive public operation and the smallest lifecycle hooks in the actual session coordinator. No extra helper library or UI.
2. Add focused tests through the actual exported coordinator with existing normalized clock/input/equipment fixtures. Cover Flow→Boxing→Flow, cut boundaries, pause/resume, seek/restart, preserved earned truth/partitions, identity/history reset and invalid-frame atomicity. Legacy live-swap mismatch checks stay green.
3. Run focused and relevant existing checks, then exercise the built coordinator entry where the existing tooling permits it. Report source/local-build evidence honestly; this is not an installed Mixed pass.
4. Update README and this record with actual outcomes; inspect the diff, commit/push explicit files, and give C4/C19 the exact patch for later integration.

Backend2 owns generated schema/package fields. The method consumes the existing planner output (variant mixed, initialState.mode, transitions with id/cueTimeMs/cutTimeMs/state.mode); no new package schema or cache path is created here. Any eventual handback field adapter belongs to its existing owner.

The live acceptance tracker belongs to session-71ffe928-8498-46be-9215-f39fd4eb9f07; mixed-webcam/mixed-vr remain pending until actual assembled journeys pass. No source test or simulated fixture is an installed pass. Screenshot is N/A for this nonvisual operation; cue/render/input acceptance remains in the umbrella plan.

## Verified checkpoint — 2026-12-03 23:26 ET

Coder c67f02cd changed only the actual coordinator. Parent reviewed the214-line diff and authored the regression, browser-runner extension and README. The final method requires both canonical equipment identity records; no fallback invents identity for a skipped segment. The same-mode live-swap body and Boxing evaluators/collision geometry are unchanged.

Parent ran `node scripts/validate-authored-mode-plan.js`, `npm test`, `npm run test:browser` and `git diff --check`: PASS. The new regression is wired into the normal unit chain. Actual public coordinator tests exercise hits across Flow→Boxing→Flow, preserved calibration/partitions, exact cuts, initial/return wrong identities, invalid-frame atomicity, entirely skipped-mode misses, seek/reset, failed-config transactionality and ordinary-content exit. The existing Chromium runner imports the actual SDK modules and observes all three modes. These synthetic SDK/browser checks are not composed gameplay, webcam/IWER or installed acceptance.

Restart resume: give C19 the final commit/hunks for merge after Infinite. Next product check is the real composed Mixed path after package/sidecar loading is assigned and the cue design is approved. Do not modify the shared live build, start a runtime detector, or implement cue UI while approval is pending. Keep Bead vzbl.1 open for integration.

## Paired content boundary — 2026-12-04 02:15 ET

Parent exercised unchanged coordinator codef5eec26 with authoring8919a38/content5c5a7c3, using the existing transport fixture's actual public producer export, AEROPKG1 binary persistence loader and frozen annotation-v2 getter. The fixture's Mixed plan passed directly to configureAuthoredModePlan: no field adapter or new schema was needed. Flow and ordinary no-knee Boxing configurations came from selectVariant/getSnapshot on the admitted package,12 actual resolved events each, not hand-written event configurations.

PASS: initial Flow; seeks9999ms Flow,10000/10001ms Boxing, backward9999ms Flow and0ms Flow; each snapshot selects the actual package chart/variant. Source annotations/configuration JSON remains unchanged and no judgement is fabricated by seeking. This was an ephemeral parent Node check through the exported SDK entry points; no product-code change or new test framework was needed.

Limits: transport music/plan and prebound equipment identity records are synthetic. This proves the actual library data seam, NOT real gear, measured input, note hits, fresh analyzed music or installed Mixed. Knee plans survive loading but await C19's separate stable typed-consumer pin before normal knee judgement/modifier validation. Existing generator hook aqda6 is assigned by C4 to6364, with C19's initial/tunable durations; it remains queued behind their separate cost-proof work. Current0.1.3 and unapproved cue UI are untouched. Bead vzbl.1 remains open; feature acceptance0/6.
