# SDK binding for asymmetric Boxing row heights

**Status: SDK supplier COMPLETE, December6 02:07ET.** Product commit `d8b8600aff2ed1c24d9b689864345280c16374ea`, tree `7c6b22d0c363fa3dfbab35e75e18768fa4568688`, pushed and remote-verified on `review/asymmetric-boxing-row-sdk`. The shared helper, setter and actual judge now retain independent top/bottom row reach; legacy behavior is preserved. Only four owned product/doc paths changed (+112/−6).

Coder4392 completed all agreed checks with exit0: focused Boxing scoring, knee57/57, full unit chain, public integration, all four check subtasks and diff check. Parent inspected both production changes and the actual coordinator regression, independently reran the Boxing scoring script and direct contracts oracle/setter probe. Original RED [.92,.92,.92]/setter rejection is GREEN [1.05,.92,.21]/setter acceptance for the approved asymmetric case. No new issue found; no extra audit or follow-up framework was added. No build, browser, device, installation or cloud action occurred in this supplier slice.

Exact product/API and test results handed to Integration467 in message `89b41828-8a51-4647-a2a5-d4d300f48845`; earlier API6df44e2a let d008 wire concurrently. NEXT EXECUTABLE OWNER ACTION: Integration/d008 normal supplier intake, existing native height-consistency test, then affected built journey. Existing broader parent Bead `aerobeat-web-assembly-zffk.3.69.14.6` remains open with its owning team for genuine Boxing song/guard/height acceptance. This supplier does not close that parent or claim physical acceptance. No additional follow-up Bead is needed.

The historical approved decision, diagnostic and scope below record why this small change was made. The completed supplier plan is archived; no SDK implementation remains open.

## Approved decision and next check

C4 assigned the SDK supplier for normal0.1.4 `.69.14.6` at01:47ET on December6. Lead71 owns only web-gameplay and reports to pico/session-43415b9f-d800-4133-977e-393b093a76a8. Integration467 and its d008 worker own native rendering, aftermath, effective run setup, supplier intake and actual builds. SDK bug: `aerobeat-web-gameplay-k9h`, claimed by session71. Root parent plan: assembly-menu-integration/.plans/2026-12-05-common-ui-kit-014.md.

Use only the approved mapping: height = calibrated anchor + family offset + (boxingColliderRowY(row, effectiveSetup).worldY - 1). Top and bottom reach are independent. No averaging, new height policy, calibration change or GameSetup/package schema workaround.

Integration confirmed exact CURRENT GP `c76667e1fba8c134bdc19499f976c96e990c49b2` / tree `6aa3b6df01da27b6cde7ab2a78209c1b272aa0a7`. Canonical main10b294c is NOT this integration line. Fresh isolated worktree `.boxing-row-reach-gameplay-71` starts at c766; old suppliers and frozen artifacts remain untouched. Next passing check: existing SDK helper and actual coordinator judge agree with the independent contracts mapping for top .13 / bottom .71 while legacy omission/zero/symmetric/no-tuning cases remain exact.

## Diagnosis before code

Observed01:56 on unmodified c766: helper with shoulder .8, uppercut offset .12 and rowReach{topRowReachWU:.13,bottomRowReachWU:.71} returned [.92,.92,.92]. Approved mapping expects top1.05, center.92, bottom.21 (within numeric tolerance). Setter rejected the same record with `boxing_height_tuning_invalid: Expected shoulderWorldY, offsets and optional tierSpacingWorldUnits only`.

Execution path: Root captured calibration/effective setup → public boxingTargetHeightWorldY → setBoxingHeightTuning → boxingTargetCenter → normal punch/guard/knee judgement. The helper accepts only one scalar displacement, and the setter cannot carry an asymmetric pair. When tuning is active, boxingTargetCenter replaces the already mapped reach Y with that scalar helper output. Thus the independent top/bottom information is lost before judging. Pure contracts mapping itself is correct; no-tuning centers already reuse it.

Most likely cause is this missing runtime binding, directly observed in helper155–158, setter539–556 and judge center559–562. Wrong calibration and renderer-only placement are alternatives for broader physical behavior, but cannot explain the direct helper result or setter rejection. No prior SDK fix attempted in this slice; scalar-only presentation cannot express an asymmetric pair. Remaining unknown is actual integrated render/aftermath/device behavior; Integration/d008 own that check.

Minimal reproduction is the three placements1/5/9 with the above pair and setter. Verification uses the existing contracts mapping as an independent oracle and actual coordinator contacts/misses, not helper-against-itself. Add focused asymmetric/edge validation to the existing Boxing scoring script; retain legacy tests. Smallest fix is one optional pair in the existing runtime tuning object, consumed by the shared helper and stored atomically by the setter.

Problem: asymmetric row displacement is lost when calibrated height tuning is enabled.
Evidence: direct source/helper/setter reproduction above; Root native consistency tests are RED for this policy.
Corrective action: optional rowReach binding with exact existing contracts row mapping.
Verification: asymmetric real coordinator cases, existing scalar/zero/omission/no-tuning and full SDK tests.
Remaining uncertainty: Root integrated/built/device acceptance remains separate.

## Public shape and scope

New runtime tuning form: `{shoulderWorldY, offsets, rowReach:{topRowReachWU,bottomRowReachWU}}`. Existing `{shoulderWorldY,offsets,tierSpacingWorldUnits?}` stays exact, including omitted/zero flattening. Reject simultaneous scalar and pair rather than guessing precedence. Validate/snapshot the pair with the existing contracts bounds/mapping, no new policy. Invalid updates remain atomic; no caller-owned mutable references or accessor execution. Missing/invalid placement retains the existing middle-row fallback.

Only SDK helper, setter/judge state types, existing scoring regression and README may change. Keep captured shoulder, family offsets, events, scoring identities, native windows, knee family, legacy directions and lifecycle untouched. No Root edits, blind tuple repin, input/audio/renderer/contracts change, browser, paid compute, deployment or cloud write.

## Tasks and checks

1. COMPLETE: recover current pin, read API/policy and Root RED test, reproduce scalar-only failure, claim k9h, isolate and checkpoint this diagnosis before code.
2. COMPLETE: bounded coder4392c945-e84c-4cca-9d20-8e4f59db739a launched01:57ET and was verified RUNNING in native list_agents; completed d8b8600 with only two SDK production files, existing Boxing scoring regression and README. No worker/background job remains. Parent owns this plan and final records. d008 remains the native consumer owner.
3. COMPLETE: parent source review and independent focused Boxing scoring/contracts oracle PASS; coder knee57 and full existing unit/integration/check/diffcheck PASS. Four explicit paths committed/pushed; exact product remote verified. Agreed verification stopped after pass.
4. COMPLETE: exact public shape and successor source pin/path/checks sent Integration/d008. SDK k9h closes with source-only scope and this record archives. Final C4 handoff names the remaining Integration-owned intake/native/built checks. Root owns its broader parent Bead and actual product acceptance; no Root source was modified here.

## Validation ownership

SDK commands: node scripts/validate-boxing-collider-scoring.js; node --test scripts/validate-knee-hand-coordinator.js scripts/validate-knee-hand-sequence.js; npm run test:unit; npm run test:integration; npm run check; git diff --check. Reuse installed dependencies, no installation needed. No duplicate proof framework or speculative gate.

Root native oracle is test/boxing-height-consistency.test.js: XR/webcam, symmetric defaults, asymmetric .13/.71, active-session pair preserved over later desired .8/.8, unchanged measured calibration/events, legacy omitted/zero and no-tuning edge0/1, and actual stored567 two-shield guard. Source results do not count as actual affected build or physical Quest acceptance.
