# Restore Root-compatible Boxing height behavior

Approval:467 reported a real normal R18 build failure and stopped all consumers; C19 owns the producer correction. C4 informed. No Pico browser, Root edits, consumer fallback or public rollout.
Bead: aerobeat-web-gameplay-gzx. Owner:C19 with one bounded coder worker.
Status: normal merge reconciled and all source checks passed; preparing pushed R18b intake. Bead remains open pending normal Root verification.

## Persisted debug diagnosis (before product edits)

**Exact observed failure.** Real R18 log reports `[MISSING_EXPORT] "boxingTargetHeightWorldY" is not exported by ".tmp/theme-snapshots/aerobeat-web-gameplay/src/index.js"` at Root `src/index.js:17` and `src/gameplay-frame-effects.js:17`, after1552 modules transform. Direct current-source Node named import reproduces `SyntaxError: The requested module './src/index.js' does not provide an export named 'boxingTargetHeightWorldY'` (exit1).

**Expected behavior / execution path.** Root statically imports the package-root helper for live targets and aftermath. Producer230 exports the helper from Boxing collision through package index; its coordinator calls the same helper for actual judging. Tuning supports independent rowReach or legacy scalar spacing, never both. Invalid/missing placement selects middle row; no tuning retains original row reach. An export-only fix would leave current flattened judging inconsistent with rendering.

**Root cause / graph.** Main1c and230 diverge at `10b294c1784e412fa922813da5f52f4c01ee797f`.230's tree is `fe6d0b8321be90fffda564f609686df9224d0a56`. Main has only746 obstacle repair and1c tier regression after that base, not230 ancestry. Current coordinator directly uses shoulder plus family offset.230 includes the approved height helper, actual row binding, upper-body knees/chosen-hand judging, Mixed/heading APIs and knee phases already consumed by normal Root. Preserve existing approved ancestry, not a duplicate selective port.

**Alternative hypotheses.** Missing ancestry is demonstrated by graph/export/source. Cache/bundler defect is contradicted by direct Node failure. Consumer API spelling drift is contradicted by matching230 export. No fixes have yet been attempted here;746/1c solved separate concerns and never restored230 ancestry. Why an older divergent producer pin was selected is not established.

**Unknowns.** Normal Root may expose another build issue after relinking;467 must run R18b. No browser/hardware or Root edits belong to this lane.

**Minimal reproduction / proposed verification.** Current named import fails before execution: `node --input-type=module -e 'import { boxingTargetHeightWorldY } from "./src/index.js"; console.log(boxingTargetHeightWorldY)'`. After merge run existing public-import, measured Boxing height/tier, knee, obstacle/rating checks and full npm test. Normal Root Vite build remains467's genuine affected-product boundary.

**Recommended fix.** Normal merge230 onto current main, without reset/rewrite/switch. Resolve actual overlap only. Retain746 obstacle outcome-only finalization/audio-end completion,1c XR before/at/after-center tests,230 validated height/actual judging and upper-body knees, and retired Flow rejection. No fallback, policy or new feature.

```text
Problem: normal R18 cannot link approved gameplay height API.
Observed symptom: two Vite MISSING_EXPORT errors; direct named import fails.
Root cause: current main lacks approved230 producer ancestry.
Evidence: merge base10b294c;230 treefe6d0b8; absent export and flattened judge.
Failed approaches: none in this lane;746/1c address separate concerns.
Corrective action: normal merge230 onto current main, preserve both sides.
Verification test: height/import/knee/obstacle/tier suites and npm test;467 R18b build.
Related files/components: package index, Boxing helper, coordinator, regression gate.
Remaining uncertainty: next normal Root build, owned by467.
```
Coder worker163afaa3-e100-4251-b379-26238a2d4e8f launched with this plan/Bead, verified as a running direct child. Owns only the gameplay compatibility correction; parent owns independent read-only renderer diagnosis.

## Observed failure and required outcome

Root d8c54c8a normally consumed gameplay1c2c5d3. Vite transformed1552modules then failed because boxingTargetHeightWorldY is not exported by src/index.js. Root src/index.js and src/gameplay-frame-effects.js import this approved public helper. Previous normal producer230edd2936b114b096691a49f473d0741e50ae55 supplied both that API and matching actual judging/height behavior. Build log remains in the Root .tmp/menu-ux-r18-build.log.

The corrected producer must retain230's actual height contract and judging, approved746 obstacle/rating repair, and1c measured XR Great/Good regressions. No stub API, renderer-only height adjustment, retired Flow admission or tier-policy change.

## Execution

1. Inspect current clean main,230 ancestry and relevant code/tests; preserve all unrelated work. Record exact causal diagnosis before editing.
2. Reconcile normally on current main, preferring a normal merge over duplicate code. Resolve only demonstrated overlap while retaining both approved behaviors. Do not rewrite history or switch branches.
3. Run relevant height/public-import/obstacle/tier checks and complete existing npmtest; document actual results and remaining normal-build gap.
4. Commit/push coherent corrected source. Freeze exact commit/tree and stop all workers before handing467 the R18b intake pin.467 owns the next genuine normal build; source results alone are not installed acceptance.

Acceptance tracker:C19 session-c19cd218-3f85-4a64-bfcb-ac617b1fc6bc, new row root-height-contract-compatibility. Existing VR and obstacle rows remain unchanged; update their build-specific evidence only after rerun.

## Reconciliation and actual results

A normal two-parent merge of230 onto main1c retains both histories. Only two conflicts occurred: the package unit command and Boxing finalization. The package command retains both58 upper-body knee tests/authored-plan gate from230 and746 obstacle/rating gate. Finalization skips all squat/weave notes (746) and delegates upper-body knees to their phase reducer (230); it does not restore the retired measured-leg predicate. Comparison against230 shows only current746 completion/finalization,1c XR regression, their docs and combined gate remain different in overlapping files. Height helper, validated asymmetric/scalar tuning, real target-center routing, knee state/snapshot and heading APIs remain230 behavior.

Actual checks, all exit0:
- Direct package-root named import succeeds and returns1.0499999999999998 for top-row uppercut at shoulder.8, offset.12 and reach.13/.71 (expected1.05 with normal floating-point rounding).
- `node scripts/validate-public-imports.js` passes.
- `node scripts/validate-boxing-collider-scoring.js` passes: existing scalar/asymmetric height families/rows, real measured hits/misses, strict atomic setter, native measured XR early Great/late Good and existing temporal controls.
- `node scripts/validate-obstacle-rating-completion.js` passes42 cases, including retired Flow IDs, all Boxing rulesets, clean/contact/disabled/untracked obstacles, real rating sections and real audio-end completion.
- `node scripts/validate-knee-collider-scoring.js` passes approved retired-leg rejection/settings/genuine input boundary.
- Complete `npm test` passes: all four static checks;58/58 knee-hand coordinator/reducer tests with0 failures/skips; all existing unit scripts including height/tier/obstacles/latency/Flow/seams/rating and authored Mixed/heading; public audio/content/input integration passes.
- `git diff --check` passes. No tests weakened, no validation failures required repair after resolving the two merge overlaps.

Documentation: README normally merges230 height/upper-body documentation with746 obstacle and1c tier documentation. Historical plans arrive through their existing approved ancestry. No new product policy or UI is added.

Evidence level is source-only. No browser/device/build service was started, no Root/renderer file edited. Sole background job `bash-101` (`npm test`) completed exit0 and was collected. No children were started by this worker. Remaining genuine gap:467 must take the pushed merge commit into the normal Root R18b tuple/snapshot intake and execute its existing normal Vite build; then run the assigned built acceptance. Do not substitute the source import pass for that build. Keep `aerobeat-web-gameplay-gzx` open until R18b verifies.
