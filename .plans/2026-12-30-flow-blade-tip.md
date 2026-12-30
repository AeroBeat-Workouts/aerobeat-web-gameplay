# VR Flow: judge the blade, not the grip

In progress — aerobeat-web-assembly-3mzap, following #2609 (ypx6c) and #2615 (kgu1r). Owner: pico/session-4e2252c4-e0db-4ca7-acbe-f683be732275. Dec 30, 6:34 PM ET: bb75 relayed approval for wrist flicks. 81cf confirmed gameplay d30dbe1 on Game 6a61939c1 and 14dc21fe2. Baseline reproduced. Source complete; next: wait for 81cf’s explicit Chip slot and staged build. No release decision yet. Voice trial preparation is complete; its Dec 31 reservation stays separate.

## Decision and checks

1. **Controlled cuts first.** Exercise the real coordinator with both hands, all eight arrows, multiple speeds, clean swings, wrist turns and opposing grip. Include the inverse (grip right, tip wrong), stationary, jitter, late and non-contact controls. Compare against the seven #2615 emulated runs. Expected direction follows tip travel at blade contact, not hand intent or the earlier offline midpoint probe.
2. **One direction rule.** Use the calibrated blade endpoint displacement in the existing contact window for directional VR Flow cuts. Do not OR it with grip direction. Preserve the existing contact volume, timing, hand, direction thresholds, tracking, other modes and scoring values. No changes to stored scores. Update the gameplay README and run regression tests. No UI changes.
3. **Stage and review.** With 81cf's build and Chip slot, exercise Guest calibration and a silent workout in IWER. Capture actual judgments, replay and screenshots. A fresh reviewer checks positives and negatives before bb75 decides GO. No installation by this Lead.
4. **Latest Game.** After GO and 81cf installation, repeat affected checks on the served build. Record pins, results and limitations here and in the Bead. Quest 2 only through 5ba9 if requested. Demo stays held; no RC or Live.

## Diagnosis before implementation

Problem: VR Flow should follow the tip through contact, even when the grip disagrees.
Observed symptom: `XR left right 80ms wrist only` gives `["wrong_direction"]`, `'miss' !== 'hit'`. The inverse gets a hit instead of a miss.
Root cause: sweptSaberContactsFlowTarget finds contact with a rotating blade. qualifiesDirection calls directionSamplesAtContact → fillDirectionSample → resolvePoseAnchorAt. That last call drops rotation, so matchesAuthoredDirection sees grip XY only.
Evidence: `node --test test/flow-blade-tip.test.js` at 6cc3380: 40 pass, 98 fail. Change only rotation at a fixed grip to reproduce. Clean translation passes. Missing geometry is unlikely because contact was rejected for direction; tracking loss is less likely still because measured samples are continuous.
Failed approaches: no prior product patch. The offline midpoint probe missed one opposing swing and does not implement the approved rule.
Corrective action: use the rotated, scaled local +X endpoint of the same interpolated XR pose. Preserve webcam anchor and Boxing logic.
Verification test: require wrist-only and opposing-grip hits but inverse and stationary-tip misses in the same matrix. Check replay deltas and existing tests.
Related files/components: src/session-coordinator.js and src/equipment-pose-collision.js.
Remaining uncertainty: real calibration and timing effects require staged IWER, not inferred athlete outcomes.

## Source results, Dec 30

Regression checkpoint eb9ad5e. All 138 controlled cuts now pass. The full `npm test` passed with local sibling package resolution via a Node import hook (the linked audio checkout otherwise could not find web-hash). In seven private #2615 replays, six flick and opposing-grip misses became Great. The other 15 targets and all 98 non-target decisions stayed unchanged. This is an offline comparison, not an installed run or a score migration.

The approved scoring change alters two synthetic XR Flow expectations. The dense judge gained two hits and lost four (138 → 136 Great); the frame test moved from 107 to 106 Great. The independent contracts `resolveSaberCapsule(...).end` calculation matched the optimized endpoint results. Only XR Flow results changed; all 770 pose rows, hazards and other scenarios were unchanged. Updated both scoring fixtures and their generator notes without relaxing comparisons. No UI baseline changed.

## References

Assembly verification standard (Nov 30) and release process (Dec 1); assembly calibration plan Dec 28, #2615 results at 513ef277c. Lead acceptance keys: 3mzap-direction, 3mzap-stage, 3mzap-installed. Source direction tests are nonvisual; use judgment data, not screenshots, to decide hits. Keep private recordings out of Git.
