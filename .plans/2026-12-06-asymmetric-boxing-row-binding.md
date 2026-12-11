# SDK binding for asymmetric Boxing row heights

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
2. IN PROGRESS: one bounded coder adds the pair binding/helper/setter plus focused actual coordinator regression and README.
3. PENDING: parent review, focused Boxing scoring plus normal knee57 and full existing unit/integration/check; commit/push explicit SDK paths on a review branch. Stop once agreed checks pass.
4. PENDING: give public shape and exact successor pin/path/checks to Integration/d008, report C4, close k9h and archive supplier record. Root owns normal intake and its asymmetric native policy/render/aftermath tests plus affected built journey.

## Validation ownership

SDK commands: node scripts/validate-boxing-collider-scoring.js; node --test scripts/validate-knee-hand-coordinator.js scripts/validate-knee-hand-sequence.js; npm run test:unit; npm run test:integration; npm run check; git diff --check. Reuse installed dependencies, no installation needed. No duplicate proof framework or speculative gate.

Root native oracle is test/boxing-height-consistency.test.js: XR/webcam, symmetric defaults, asymmetric .13/.71, active-session pair preserved over later desired .8/.8, unchanged measured calibration/events, legacy omitted/zero and no-tuning edge0/1, and actual stored567 two-shield guard. Source results do not count as actual affected build or physical Quest acceptance.
