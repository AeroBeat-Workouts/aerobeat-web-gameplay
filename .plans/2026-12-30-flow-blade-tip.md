# VR Flow: judge the blade, not the grip

In progress — aerobeat-web-assembly-3mzap, following #2609 (ypx6c) and #2615 (kgu1r). Owner: pico/session-4e2252c4-e0db-4ca7-acbe-f683be732275. Dec 30, 6:34 PM ET: bb75 relayed approval for wrist flicks. Next: reproduce the mismatch on gameplay d30dbe1 and confirm the integration base with 81cf. Voice trial preparation is complete; its Dec 31 reservation stays separate.

## Decision and checks

1. **Controlled cuts first.** Exercise the real coordinator with both hands, all eight arrows, multiple speeds, clean swings, wrist turns and opposing grip. Include the inverse (grip right, tip wrong), stationary, jitter, late and non-contact controls. Compare against the seven #2615 emulated runs. Expected direction follows tip travel at blade contact, not hand intent or the earlier offline midpoint probe.
2. **One direction rule.** Use the calibrated blade endpoint displacement in the existing contact window for directional VR Flow cuts. Do not OR it with grip direction. Preserve the existing contact volume, timing, hand, direction thresholds, tracking, other modes and scoring values. No changes to stored scores. Update the gameplay README and run regression tests. No UI changes.
3. **Stage and review.** With 81cf's build and Chip slot, exercise Guest calibration and a silent workout in IWER. Capture actual judgments, replay and screenshots. A fresh reviewer checks positives and negatives before bb75 decides GO. No installation by this Lead.
4. **Latest Game.** After GO and 81cf installation, repeat affected checks on the served build. Record pins, results and limitations here and in the Bead. Quest 2 only through 5ba9 if requested. Demo stays held; no RC or Live.

## References

Assembly verification standard (Nov 30) and release process (Dec 1); assembly calibration plan Dec 28, #2615 results at 513ef277c. Lead acceptance keys: 3mzap-direction, 3mzap-stage, 3mzap-installed. Source direction tests are nonvisual; use judgment data, not screenshots, to decide hits. Keep private recordings out of Git.
