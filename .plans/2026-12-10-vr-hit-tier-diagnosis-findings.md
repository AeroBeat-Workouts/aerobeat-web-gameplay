# C19 bounded VR tier diagnosis

Source investigation completed 2026-12-10. Bead aerobeat-web-gameplay-b1h. Parent owns the main plan, integration and policy decisions. Gameplay main@746ecb2; read-only normal host menu-integration@c1a39c18 with pre-existing dirty work preserved.

## Exact observed failure

Derrick reports VR hits only display Great, never Good or Perfect. This task did not reproduce his headset session: browser/hardware were explicitly excluded. Source and existing tests establish that **all real Flow contacts being Great is intentional**, not evidence of a broken caption mapper. Boxing can produce Good. Perfect is not a supported tier.

## Expected behavior and authority

- Gameplay README:170 explicitly specifies Flow contact anywhere in its eligible window = Great/100; delayed qualified noncontact = miss/Almost/50/combo retained; far miss = Miss/0/combo broken. Boxing grading remains separate.
- Assembly `.plans/archive/2026-10-13-flow-center-swaps-three-tier-feedback.md`:3,20 records Derrick's approved all-real-Flow-contact Great policy. That historical plan's near Good label is superseded, not current policy.
- Assembly `.plans/2026-10-16-public-device-followup-runtime-progress-flow-good.md`:52–56 records Derrick's explicit later decision: defer near reward until the normal Miss boundary, call it Almost/yellow/50, let intervening real contact earn Great, preserve Boxing policy.
- Public contracts `src/gameplay-contracts.js`:683–704 accepts optional tier great/good/almost/miss/ignored. There is no Perfect. Gameplay `scripts/validate-athlete-rating.js`:38 explicitly rejects perfect.

## Execution path

1. Gameplay `src/session-coordinator.js`:375 locks input kind from the explicit XR start. Flow and Boxing still share the scoring resolver; XR does not independently force Great.
2. Flow `src/session-coordinator.js`:1603–1651 sweeps the resolved saber, including XR-specific volume/direction handling at1620/1630, then forwards actual contact time and temporal half to `recordJudgementAt`.
3. Boxing `src/session-coordinator.js`:1883–1898 uses XR target extents and a real-punch qualifier, then preserves `swept.hitDepthHalf`. Guards at1909–1924 use both contacts and classify front only if BOTH are front.
4. `src/equipment-pose-collision.js`:527–553 finds the first qualified sampled glove contact. `hitDepthHalf` is temporal, not a quality/accuracy metric: time strictly before beat center is front; at/after center is back.
5. `src/session-coordinator.js`:2099–2108 maps every Flow hit to great. Other hits map front→great, back→good, absent half→good. Thus Boxing punch/guard Good is reachable after center; normal early first contact favors Great. This does not prove which contacts Derrick made.
6. Knee `src/session-coordinator.js`:1930–1953 scores measured same-side knee contact, passing NO depth half. Under the present resolver its successful Boxing knee judgement is good, not great. No separate knee policy requirement was found that makes this an unambiguous defect. Existing knee tests assert contact and identity, not exact tier.
7. `recordJudgementAt` at2118–2134 writes tier into the immutable judgement and feeds that SAME tier to score. `makeJudgement` at2677–2681 preserves it; tier base points at2731–2736 are Great100, Good50, Almost50, Miss0.
8. Normal host `src/index.js`:4062–4069 projects native feedback from the latest ledger entry. `src/gameplay-frame-effects.js`:41–53 maps actual tier to Great/Good/Almost/Miss, with no XR branch and no universal-hit→Great rewrite.
9. Normal host `src/integration/app.js`:368 passes HUD feedback into the Playing view. `src/integration/gameplay-v2.js`:259–294 paints that supplied label for its existing half-second animation; it does not assign a tier. Separate target projection `src/session-render-projection.js`:143–149 also preserves great/good/miss, with historical non-Flow almost→good alias; the common HUD deliberately does not use that alias.

## Most likely root cause

For Flow, the reported lack of Good/Perfect follows approved scoring vocabulary: actual contacts are deliberately Great regardless of early/late timing, and the near category is Almost, not Good. Perfect does not exist in the public contract, resolver or rating vocabulary. No demonstrated production caption bug was found in this bounded source path.

For Boxing, source permits Good and the host preserves it. Earliest qualifying pre-center contact naturally yields Great. A claim that Boxing can ONLY produce Great is not supported by this source. The reported run's exact mode, ruleset, judgement ledger and served supplier revision remain unknown.

## Alternative hypotheses

1. Flow policy expectation mismatch: strongly supported by current source, tests and approved decisions.
2. Boxing contacts occurred before center: mechanically plausible because earliest qualified contact is selected; not observed in Derrick's session.
3. Stale installed supplier or a different feedback surface: not resolved without exact built tuple and a native captured late Boxing judgement. Current normal-host source has no forced-Great mapper.
4. Missing Perfect due to a bug: contradicted by public vocabulary and explicit rating rejection; adding it is a product-policy/API change, not a repair.

## Why previous fixes failed

No prior fix was attempted in this assignment. Historical near-label policies changed explicitly; do not restore the October13 near-Good wording over the later Almost decision. Do not change geometry or temporal bands simply to create a distribution of captions.

## Minimal reproduction and verification

Existing gameplay production-coordinator oracle `scripts/validate-gameplay-session.js`:384–398 drives real resolved hilt/tip contact at900/1100ms around center1000 and requires hit/great/100 for all four cases. Lines401–407 require finalized near miss/almost and far miss/miss. These are synthetic source-boundary checks, not XR headset proof. Boxing first-contact split is directly implemented at the sweep/resolver boundary; current focused Boxing/knee tests do not explicitly pin both XR tier outcomes.

Normal-host `test/hosted-gameplay-hud.test.js`:190–194 already exercises Great/Good/Almost/Miss through the actual extracted native HUD method;101–111 separately covers both VR and2D HUD admission. No new test is warranted solely to restate intentional Flow behavior.

Next genuine product check, when parent is authorized to use browser/hardware: select the exact normal built supplier tuple, capture a known at/after-center qualified Boxing hit and its native `tier`, then inspect the same commit's HUD label. If native good becomes visible Great, that is a concrete caption defect; if native great, inspect contact timing before changing policy. No build, browser, device or installed acceptance is claimed here. Gameplay package has no standalone build script; Assembly owns the affected full build and this host was explicitly read-only.

## Actual commands and results

Gameplay, all exit0 in one chain:

```sh
node scripts/validate-gameplay-session.js
node scripts/validate-flow-collider-collision.js
node scripts/validate-boxing-collider-scoring.js
node scripts/validate-knee-collider-scoring.js
node scripts/validate-latency-tolerant-scoring.js
node scripts/validate-athlete-rating.js
```

Gameplay static checks: `npm run check:jsdoc`, `npm run check:imports`, `npm run check:components` each PASS. Browser-related check intentionally not run. `npm pack --dry-run --json` initially failed exit1 with an npm log-write error under `/home/derrick/.npm/_logs`; repeat using `--cache /tmp/aerobeat-tier-npm-cache` PASS (20 package entries). `git diff --check` PASS. This is packaging/static proof, not an Assembly build.

Read-only host: `node --test test/hosted-gameplay-hud.test.js` exits1:26 PASS/3 FAIL. All direct caption and VR/2D read tests pass. Three teardown-related tests fail with `this.releaseMemorySongFamily is not a function` at test lines263/380 (two modes); extracted Native test class omits that current teardown dependency. This existing fixture issue is not a tier-label failure, was not repaired, and the suite is NOT reported green.

## Recommendation and ownership

No production change or new regression test. Ask Derrick for a scoring-policy decision only if he wants a distinct Perfect tier or timing-quality-based Good versus Great in Flow. That would need explicit definitions, points/rating/contract compatibility and tests; it must not be silently introduced as this bug fix. For Boxing-only complaints, first obtain the native late-hit observation above.

Only file created by this worker: `.plans/2026-12-10-vr-hit-tier-diagnosis-findings.md`. No existing file edited, no host edits, no commits, no new children, no browser/hardware. Parent's untracked owning plan is preserved.

## Authorized follow-up: pin both measured XR Boxing tiers

Parent accepted the intentional Flow/no-Perfect diagnosis and requested two directly relevant XR reachability regressions. This supersedes the initial no-new-tests recommendation above, without changing any policy or production code.

Changed only existing `scripts/validate-boxing-collider-scoring.js`:45–49 adds an optional native start request to the existing ready helper;65–92 adds two measured uppercut-left cases around beat center1000ms, using the existing measured evidence, equipment pose and public coordinator helpers:

- `xr-tier-early`: off-target measured wrist at850ms, upward punch at950ms. Exactly one public Play hit with tier `great`, negative first-contact timing offset,100 base points, XR partition suffix, and commit at950ms.
- `xr-tier-late`: first measured off-target wrist at1050ms, upward punch at1150ms. No pre-center pose history exists. Exactly one public Play hit with tier `good`, nonnegative first-contact timing offset,50 base points, XR partition suffix, and commit at1150ms.
- Both begin with no judgement, validate the actual public judgement schema and empty diagnostics, and remain exactly-once after a subsequent measured frame. Neither injects a tier or calls a private scorer. Native XR starts use `{schema:"aerobeat/gameplay_session_start",version:1,purpose:"play",input:"xr"}`; the existing Boxing collider variant is unchanged.

Initial fixture setup at y=-1 failed public evidence admission (`input_evidence_invalid`): the reused helper supplies a grid cell, so its normalized coordinate must remain in bounds. Corrected only the new fixture's off-target starting y to-0.4 (still physically outside the target), preserving production and assertions. This was an invalid setup failure, NOT a production baseline failure or bug-fix RED.

Validation: `node scripts/validate-boxing-collider-scoring.js && npm test` PASS exit0. Full npm test includes all four static scaffold checks, all21 existing unit scripts (including the new cases) and public integration. The console check is a static Playwright configuration scan, not a browser run. No browser/device/host build was run. **Real normal built Boxing→native good→visible HUD observation remains explicitly pending.**

Follow-up owned files: `scripts/validate-boxing-collider-scoring.js` and this findings document. No production/host edits, commits or children. Parent still owns the main plan/Bead and final integration.

## Debugging record

Problem: VR hits reported always Great, no Good/Perfect.
Observed symptom: Human report; source confirms every real Flow contact is Great.
Root cause: Intentional Flow contact policy and no Perfect vocabulary; Boxing-only runtime cause remains unknown.
Evidence: Resolver2099–2108; glove sweep553; judgement2681; host feedback41–53; approved October13/16 decisions; existing passing gameplay checks.
Failed approaches: None attempted. Host full HUD suite has three unrelated extracted-fixture teardown failures.
Corrective action: No production repair justified. Human policy choice for new tiers; exact native late-Boxing capture if complaint is Boxing-specific.
Verification test: Existing Flow hilt/tip Great and native HUD four-caption checks; next real built Boxing late-hit→ledger→HUD observation.
Related files/components: Gameplay coordinator/equipment sweep, public contracts, normal host frame-effects/native HUD/Playing presenter.
Remaining uncertainty: Exact human run/mode/served build and whether its native Boxing late contact was good.
