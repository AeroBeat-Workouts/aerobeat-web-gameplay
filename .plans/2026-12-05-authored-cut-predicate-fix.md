# Restore authored-cut checks after legacy-knee retirement

Owner: Lead71, discovered during producer qp96j/consumer vzbl.19 R2 intake. Current clean SDK checkpoint bcae33c (runtime e0e7c260). This is a bounded source bug fix, not a format, route or cut-safety relaxation. Do not edit frozen consumers.

## Exact observed failure
Producer's actual R2 public coordinator probe throws `ReferenceError: isKneeAction is not defined` in session-coordinator.js2617, called by configureAuthoredHeadingPlan433, on the Boxing-knee chart binding. The exact frozen e0 consumer also has only two references and no declaration/import. No all-bindings pass exists.

## Expected behavior
Supported ordinary events in all collider variants must reach the same active/late span check. Unsafe cuts reject with authored_heading_cut_unsafe; valid cuts must not fail because of a missing function. Legacy measured-leg knee events remain rejected; upper-body knee phases remain fully protected.

## Execution path
Actual package binding -> configureContent/normalized immutable events -> configureAuthoredHeadingPlan -> authoredEventSpan -> ruleset BoxingKnee condition invokes undeclared isKneeAction. A second call in the note predicate also affects supported non-note/non-punch demands such as Flow bombs.

## Most likely root cause
The old measured-leg knee predicate was retired, but two old authored-span references survived. validateEventForVariant2752 rejects knee_left/right and2775–2776 accepts only ordinary supported Boxing punch/checkpoint actions. Supported upper-body knee-drop events are separately handled first at2608–2610. Defining a fake always-false predicate or restoring obsolete leg input is the wrong fix.

## Alternatives
Wrong producer build is contradicted by the same undeclared references in our exact e0 pin. A malformed R2 chart would produce a validation error, not this missing lexical identifier; valid ordinary BoxingKnee configuration reaches it. Visual approach/timing policy cannot explain a ReferenceError.

## Previous fixes
None for this SDK defect. Flow may short-circuit the expression, which explains why prior selected Flow cases did not expose it; it is not evidence the other bindings work.

## Unknowns
Later actual R2 Start/render/transport behavior is not yet tested. Producer owns exact all-four-binding real-packet rerun; Lead71 owns coherent rebuilt consumer and native browser journey.

## Minimal reproduction and proposed verification
Add ordinary BoxingKnee punch and Flow bomb cases to the existing exported-coordinator authored validator. A safe full-circle plan should reproduce the missing-function failure before the fix. Afterward it must pass while exact early and late inclusive boundaries still reject transactionally. Existing upper-body knee/legacy-rejection tests remain required. No synthetic case substitutes for the real R2 import/VR Start.

## Recommended fix / executable steps
1. Checkpoint is clean bcae33c. Claim a new SDK bug Bead linked to vzbl.19.
2. Remove only the unreachable legacy-knee timing branch and the dead knee alternative from the ordinary note predicate. Do not alter any supported-event span, timing value, route or gate.
3. Run focused authored regression and existing knee regressions; commit/push the owning source, give producer its authoritative runtime pin.
4. Repin ONLY SDK in the existing separate consumer tuple, rebuild actual private entry, run unchanged R2/final394 real file chooser/VR Start/native-cue/transport case. Old frozen builds remain immutable.

## Debugging record
Problem: stale legacy predicate in authored event spans.
Observed symptom: actual R2 BoxingKnee binding ReferenceError.
Root cause: undeclared retired isKneeAction references survive current normalizer retirement.
Evidence: source2617/2618, current rejection2752 and supported-action whitelist2776.
Failed approaches: none; no wrapper/skip/validator relaxation authorized.
Corrective action: remove unreachable legacy branches, keep current upper-body/full active/late windows.
Verification test: existing public authored validator plus real R2 binding/browser reruns.
Related files: src/session-coordinator.js, scripts/validate-authored-mode-plan.js.
Remaining uncertainty: rebuilt/native/physical acceptance, explicitly pending.

## Source result,10:17ET

Owned bug `aerobeat-web-gameplay-6je` is in progress. New existing-validator cases reproduce the exact undefined predicate before the fix (boxing-knee-punch safe-route assert, source2617). After the two dead references are removed: public authored validator PASS, including safe BoxingKnee punches/Flow bombs and exact inclusive early/late rejection; existing upper-body knee coordinator38/38PASS, including legacy-leg rejection and full preparation/recovery guards; normal npm run check and git diff --check PASS. Job993 exit0/collected. No supported event windows,1000ms deadline, route/schema or body/scoring rules changed. Only source fix/regressions/this plan are staged for review/mixed-engine-cues. Source checks do not claim real R2/all-bindings/VR/physical acceptance; producer and consumer reruns are next.
