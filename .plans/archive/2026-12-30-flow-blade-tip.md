# VR Flow: judge the blade, not the grip

Latest Game verification complete — aerobeat-web-assembly-3mzap (#2622), following #2609 and #2615. Owner: pico/session-4e2252c4-e0db-4ca7-acbe-f683be732275. Dec 30, 6:34 PM ET: bb75 relayed approval for wrist flicks. After independent QA and GO, 81cf installed Game b1975e798 with gameplay 1171b283c. All assigned checks passed. Next: tracker steward sync. Demo remains held.

## Installed Latest, Dec 30 at 8:35 PM ET

Three silent Guest runs in emulated VR completed calibration and reached play. The served entry matched the staged integration-CEWD3KSm.js. All 51 judgments matched replay with no page errors. On notes 12, 13 and 20 the wrist flicks earned three Greats. The larger inverse also earned three Greats because the tip reversed and traveled 0.05612, 0.05424 and 0.05474 along the arrows, above 0.05. Stationary blades missed all three for wrong direction.

Private evidence: flow30-b1975e798/*live2033 (reports, compressed captures and screenshots). These were partial workouts, not physical Quest tests. The Chip slot was returned. No stored scores changed.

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

## Dense chart diagnosis (#2622, initial candidate superseded)

Corrected candidate ready for staging. Dense chart: 137 Great (two gains, three valid rejections versus d30dbe1). Frame test: 107 Great. Both fixture files matched the independent geometry-first run exactly. Full npm test passed again and all seven #2615 comparisons reproduced the six gains with no other judgment changes. 81cf controls the Chip slot; staging cutoff 11:20 PM ET or defer until Daily finishes.

Problem: n89 should hit on later valid contact. Observed symptom: `wrong_direction` instead of Great at +153.5 ms. Root cause under test: after first contact, direction-first pruning skips some geometry tests. A partially checked segment can then be remembered as empty. Evidence: geometry-first XR comparison recovers n89 at 59.88° within ±60° and shifts only n91 commit by one frame. The original +139.75 ms hit was 69.9° off. Other losses n78, n114 and n131 never came within 60° (best 72.0°, 65.4°, 61.8°). Failed approach: checking only the old hit timestamp misses later valid contact. Corrective action: prevent incomplete XR scans from writing empty-segment results in src/equipment-pose-collision.js. Verification: require exact parity with the geometry-first dense reference and recheck captures. Remaining uncertainty: staged behavior and performance.

### Verification of the cache correction

The frame test failed `every published snapshot matches the unoptimised coordinator`: 107 Great and 43,350 points versus the initial tip fixture’s 106 and 42,250. The same partial-scan issue was the leading explanation. A change to unrelated scoring or accidental fixture drift was less likely: disabling XR direction pruning independently produced the exact new snapshot hash (22ba1db2…) and all three control scenarios stayed identical. The dense judge file matched the geometry-first reference byte for byte too. Refresh only the affected frame expectation and compare again. The existing dense fixture now guards n89, including its exact timing.

On d30dbe1 with grip direction, n89 was already Great at +139.75 ms with or without pruning. The geometry-first control changed timing and slice data on three other judgments, but no grades or counts. These are synthetic results, not evidence of a missed live n89.

## Prechange comparison, Dec 30 at 7:11 PM ET

Eight silent Guest runs on retained Game 14dc21fe2 (COjuQqCr) exited cleanly. Chip slot released. Six captures retrieved; collect clean and reverse in the next authorized slot. Original replay matched 102/102 judgments. Replaying those same captures against gameplay 1171b283c recovered 12/12 fast, slow, regular wrist and opposing-grip cuts. Three stationary misses and 84 unrelated judgments stayed unchanged. This is offline comparison, not staged acceptance.

The inverse input was not a pure negative. Two hits initially looked wrong. The recorded tip moved up from 2.432 to 2.483 on note 12 and down from 1.477 to 1.426 on note 20 in the qualifying windows. Both cleared 0.05. The raw samples also reversed briefly, ruling out interpolation alone. Note 13 missed. Keep this mixed case and test a smaller forward grip excursion separately on stage. Check the resolved endpoint before classifying the motion. Do not change the threshold.

## Stage, Dec 30 at 8:23 PM ET

Game b1975e798 on 97112b619, UI 3fffaa1, gameplay 1171b283c. The first navigation was invalid: the installed driver requested Latest instead of the retained entry. The stage-only driver read the retained files directly and verified integration-CEWD3KSm.js (28d6c631…). No product change. The earlier 14dc21fe2 captures used the served entry; all eight are now retrieved and the original replay matched 136/136. Clean and reverse remained unchanged under the new judge.

Chip slot 1 released. Eleven silent Guest VR emulations through calibration, Home, Preview and play matched replay on all 187 judgments. All 15 clean, fast, slow, flick and opposing-grip targets were Great. Stationary, reverse and small inverse gave nine wrong-direction misses. The larger inverse produced three Greats: actual tip motion briefly followed the arrow by 0.0524, 0.0543 and 0.0523 during contact. Late gave three misses. Depth gave two Almost and one Great; this is not a no-contact test. Private evidence: flow30-b1975e798/*stage2017 (iwer-vr.json, playing screenshots and compressed captures). No physical hardware or installed acceptance claimed.

Fresh QA 21cc0d0a-a4b7-41d0-9f65-67cf4a2695b8 verified running: inspect staged captures and replay, four dense cases, tests and simplicity. Reviewer recommended GO after reproducing 187/187 judgments, 138/138 tests and all four dense outcomes. InverseSmall never exceeded 0.0201 forward tip travel despite forward grip. No actionable mismatch. Naming the memo eligibility condition could improve readability but would not alter behavior; leave the verified product pin intact. bb75 authorized installation at 8:28 PM ET.

## References

Assembly verification standard (Nov 30) and release process (Dec 1); assembly calibration plan Dec 28, #2615 results at 513ef277c. Lead acceptance keys: 3mzap-direction, 3mzap-stage, 3mzap-installed. Source direction tests are nonvisual; use judgment data, not screenshots, to decide hits. Keep private recordings out of Git.
