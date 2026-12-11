# Optional authored heading runtime

Status: bounded actual-Start QA fix and native/bridge source checks complete; ready for parent private build rerun. Parent explicitly authorizes the minimal coherent commit/push; actual browser/VR acceptance remains parent-owned.
Owner: delegated SDK coder under parent-claimed aerobeat-web-assembly-vzbl.10.1.
Base: clean detached b8c7cc712f869a14003d56923feacbba7e870f8f.

## Decision and next check
Add configureAuthoredHeadingPlan(ninetyPlan) beside configureAuthoredModePlan. Consume the actual closed planner fields: variant, initialState, transitions with cueTimeMs/cutTimeMs and numeric clockPosition/headingDegrees. Clockwise is positive, in 30-degree steps. No time adapter or heading projection belongs in this SDK.

Reuse authoredEventSpan and existing history-reset hooks. Validate every selected immutable Mixed segment, not inactive events from the other chart. Reject cuts touching full event activity/late windows, including canonical knee preparation/recovery. Apply heading selection and incompatible-history clearing before scoring. Preserve calibration, target timing and existing judgements. Explicit seek/restart reconstruct heading; content/Mixed configuration clears it.

## Tasks
1. Read README, existing authored-mode plan and actual planner schema (complete).
2. Implement additive API, snapshot and minimal lifecycle hooks (complete).
3. Exercise actual exported coordinator with existing fixtures, then focused authored/knee and normal check/unit/integration gates (complete).
4. Record files, actual tests and API semantics for parent integration; parent owns README/integration docs and exact commit/push (complete).

## Scope and evidence
Only this SDK worktree/source/tests and this checkpoint are owned. Assembly index and authored-transition-timeline helper are other owners' files. No Flow-knee unrelated fix, legacy fallback, UI, world/head rotation, recalibration, fabricated input, retimed or dropped targets. Screenshot N/A for this nonvisual SDK boundary. Tests are synthetic source evidence, not assembled/device acceptance. Parent owns integration acceptance and Bead closure. Timer tool unavailable in this delegated session.

## Final source checkpoint — December 4, 12:46 ET

Changed only src/session-coordinator.js, scripts/validate-authored-mode-plan.js, scripts/validate-knee-hand-coordinator.js and this checkpoint. README is deliberately left to the parent documentation/integration pass. Private node_modules links reuse the existing pinned .mixed-knee-qa-contracts and .mixed-knee-qa-hash; no foreign writes or dependency installs.

The public API is configureAuthoredHeadingPlan(ninetyPlan). Snapshot authoredHeadingPlan is null by default, otherwise {variant:'ninety', currentState:{clockPosition,headingDegrees}, cursor, segmentStartMs, nextTransition}. Incoming cut time is inclusive. The actual numeric sequence wraps negative headings as 330/300 degrees, not strings or signed substitutes. Configuration requires closed complete four-transition excursions with canonical candidate-derived identities. It accepts section/drop and current manual authored candidate kinds. Caller configures content/Mixed first, then heading, before start; prospective measured-controller projection belongs to assembly.

Heading cuts clear incompatible continuous/evidence history before mode-cut finalization or normal scoring, without clearing earned outcomes or calibration. Current real evidence may establish only an incoming baseline; delayed measurements predating the heading start cannot bridge it. Future knee reducers are rebuilt cleanly, not left cancelled by the shared reset hook. Exact seek, paused-clock synchronization and restart derive the deterministic heading; ordinary paused advance does not. Successful configureContent/configureAuthoredModePlan clears previous heading.

Read-only QA worker 170ea9ff-fdbc-4251-9db3-b2754a4515a0 was launch-verified running and completed. It found two concrete admission mismatches (current manual authored kind/280-character ID admission; incomplete/noncanonical plans). Both were corrected and covered in the existing regression; no additional lifecycle defect was found. No worker edits or commits.

Actual results, all exit 0:
- node scripts/validate-authored-mode-plan.js: original Mixed plus heading exact cuts, real measured hits, partitions/calibration preservation, invalid-frame atomicity, history reset, skipped misses, strict admission, inactive-other-mode event exclusion, eight-state clockwise/counterclockwise seek and content exit.
- node --test scripts/validate-knee-hand-coordinator.js scripts/validate-knee-hand-sequence.js: 55/55 pass, zero skips/TODO; two new heading cases cover full canonical reservation rejection and actual native post-cut knee scoring.
- npm test: complete normal check, unit chain and public integration pass on final source, job bash-125 collected.
- git diff --check: pass.
- Ephemeral actual public bakeAuthoredVariantPlan from read-only .mixed-engine-authoring into the exported coordinator: eight exact manual cuts admitted and seek-selected correctly, zero manufactured judgement. Explicit synthetic actions/timing, not assembled/device evidence.

Source-only evidence. No new browser/device/installed acceptance is claimed. All jobs bash-107/bash-119/bash-125 collected; QA worker complete. No commit or push; parent owns the exact integration commit and Bead closure.

## Approved manual Mixed admission follow-up — December 4, 12:48 ET

Parent explicitly approved the minimal real-source extension for HAND-AUTHORED sidecars. Added only sourceCandidateKind === 'authored' alongside section/drop to the existing Mixed predicate; every other predicate is unchanged. No relabelled candidate or fallback. The existing focused validator now admits canonical manual Mixed, selects its two cuts, preserves source data and rejects an unknown kind transactionally.

Actual schema fields match the public producer without an adapter: plan {variant:'mixed', initialState:{mode:'flow'}, transitions}; each transition {id, sourceCandidateId, sourceCandidateKind:'authored', cueTimeMs, cutTimeMs, authoredBeat, state:{mode}}. Actual bakeAuthoredVariantPlan produced mixed:authored:manual-0/1 with cuts 3000/7000ms; exported SDK selected Boxing/Flow exactly. The ephemeral genuine producer seam also rejected unknown kind without snapshot mutation. Actions/timing and empty charts are synthetic source evidence, not assembled/device acceptance.

Final focused validator, complete npm test (including 55/55 knee/sequence cases) and git diff --check all PASS, exit0; final job bash-127 collected. No browser launch/gate was run. Same four SDK files remain the only outputs, no commits/pushes. No open SDK dependency remains.

## Actual native Start QA feedback — bounded fix

Base SDK8212b748; assembly7670c466. Bead aerobeat-web-assembly-vzbl.10.1 stays open for parent real QA. Parent owns build fingerprint, private bootstrap and source plans. This slice owns only SDK source/regressions/checkpoint and the existing assembly runtime regression.

### Diagnosis (complete before code)
- Exact observed failure: actual private VR Start records authored_mode_plan_invalid / 'Record contains unknown or symbolic fields', before XR/audio. Genuine full137-event Flow and five-cue import already pass.
- Expected behavior: approved optional cueDurationMs2400/600 and manual12→11→12 pass the native consumer without changing demand or safety.
- Execution path: normal library import→existing VR Start→assembly configureAuthoredTransitionGameplay→configureAuthoredModePlan→closed plan whitelist at341. Then configureAuthoredHeadingPlan reaches the legacy four-cut/canonical-right sequence at388–410.
- Root cause: consumer contract lag. The real sidecar carries cueDurationMs omitted from SDK allowed keys. A second source-proven mismatch rejects the approved authored-only adjacent30-degree route. The parent diagnostic's 'adjacent90' wording is a typo; the explicit approval is30.
- Alternatives: IWER/audio/import failure is contradicted by normal304ea Start on the same engine and successful real import. Duration-vs-audio length does not explain this structured field rejection.
- Previous fixes: none for this actual failure. Earlier source cases used old field/route shapes, so they did not exercise the new combination.
- Unknowns: later actual rendering/scoring/lifecycle/device behavior. Parent reruns the same actual private driver after these pins; source tests cannot settle it.
- Minimal reproduction: load unchanged genuine15e09Easy full-five package, then existing Play in VR in private7670 build.
- Verification before fix: malformed optional duration reproduces closed admission; valid2400/600 plus a two-cut manual route reproduces each mismatch independently. Existing omitted-duration/detected paths remain controls.
- Recommended fix: whitelist only optional cueDurationMs, require positive finite and exact cue-to-cut binding (microsecond numeric tolerance); separate all-authored adjacent30-degree routes within10,11,12,1,2 ending12 from unchanged detected sequence validation. Preserve every selected-event span guard.

Debugging record: Problem=native review Start; symptom=closed field rejection; root=SDK contract lag; evidence=actual parent capture and SDK341/388–410; failed approaches=none; action=minimal admission fix; verification=native/real closed-loader regressions then same parent privateStart; files=session-coordinator.js and existing regressions; uncertainty=actual later product flow.

Native fix COMPLETE: only the two plan whitelists/duration bindings and authored-route branch changed; full selected-event safety is untouched. Full npm test PASS on final native source, including55/55 knee/sequence, all ordinary unit validators, new optional-duration/manual-route negatives and public integration; git diff --check PASS. Initial full run failed one newly written overbroad mixed-kind negative: base8212 already accepted canonical detected/authored mixtures, so the test now preserves that old valid control while mixed-kind noncanonical two-cut routes still reject. No product gate was waived or legacy behavior tightened.

Native worker83b owns the existing validator; bridge worker226 owns only the existing assembly runtime test. Exact source push and parent actual rerun follow these completed native checks; real private rendering/Start is not claimed here. Genuine artifact remains unchanged at authoring .tmp/engine-review-15e09-easy/hand-authored-review.aeropkg, SHA256 ea298468fd5faba22d223eff8144b6dac387e7001a9e409b9b0e6471a6d8ddd3.
