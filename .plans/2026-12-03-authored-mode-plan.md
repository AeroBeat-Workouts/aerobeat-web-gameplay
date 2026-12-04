# Authored Mixed mode in the real coordinator

Status: approved isolated implementation, not integrated or released.
Owner: Mixed/Direction Lead, session-71ffe928-8498-46be-9215-f39fd4eb9f07.
Assembly Bead: aerobeat-web-assembly-vzbl.1, parent vzbl.
Base: gameplay49c1c242f9250cfb2c4052e8bde8eecf849e1620 in .mixed-mode-runtime.

## Current action and approval

Coordinator43415 approved this isolated non-UI patch at19:38. Do not edit C19's shared worktree, Boxing collision, assembly projection, UI or live build. Tell C19 the session-coordinator.js hunks before edits. His merge remains after Infinite. Derrick's cue design is a separate gate and is not approved for runtime UI.

Add configureAuthoredModePlan({plan,flowConfiguration,boxingConfiguration},options?) before the run. Consume the existing deterministic planner's Mixed output, not a runtime detector. The authoritative audio clock alone selects the baked mode. Preserve calibration, existing earned judgements and each mode's scoring identity. Reset incompatible motion history at a real mode cut. Ordinary configureContent and same-mode applyLiveChartSwap retain their existing behavior; do not relax the latter's restrictions.

The two existing content configurations are normalized before committing. Bind the selected chronological segments to their own immutable event truth/settings. Repeated mode visits must retain that mode's run-locked equipment identity. Seek/restart reconstruct the authored mode deterministically using the existing seek/reset truth semantics. Do not consume an outgoing pose as incoming equipment or count a mode change as a new measured sample. Invalid frames must not partially commit a transition.

## Work and checks

1. Implement the additive public operation and the smallest lifecycle hooks in the actual session coordinator. No extra helper library or UI.
2. Add focused tests through the actual exported coordinator with existing normalized clock/input/equipment fixtures. Cover Flow→Boxing→Flow, cut boundaries, pause/resume, seek/restart, preserved earned truth/partitions, identity/history reset and invalid-frame atomicity. Legacy live-swap mismatch checks stay green.
3. Run focused and relevant existing checks, then exercise the built coordinator entry where the existing tooling permits it. Report source/local-build evidence honestly; this is not an installed Mixed pass.
4. Update README and this record with actual outcomes; inspect the diff, commit/push explicit files, and give C4/C19 the exact patch for later integration.

Backend2 owns generated schema/package fields. The method consumes the existing planner output (variant mixed, initialState.mode, transitions with id/cueTimeMs/cutTimeMs/state.mode); no new package schema or cache path is created here. Any eventual handback field adapter belongs to its existing owner.

The live acceptance tracker belongs to session-71ffe928-8498-46be-9215-f39fd4eb9f07; mixed-webcam/mixed-vr remain pending until actual assembled journeys pass. No source test or simulated fixture is an installed pass. Screenshot is N/A for this nonvisual operation; cue/render/input acceptance remains in the umbrella plan.
