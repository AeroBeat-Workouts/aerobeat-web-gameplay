// @ts-check
// Exercise the actual exported coordinator. Fixture evidence is synthetic and
// proves this nonvisual runtime boundary only, not an assembled/installed run.
import assert from "node:assert/strict";
import { createAeroGameplaySessionCoordinator } from "../src/index.js";

const hash = (c) => ({ schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: c.repeat(64) });
const equipmentIdentity = (c) => ({ schema: "aerobeat/equipment_config_identity", version: 1, algorithm: "sha256", value: c.repeat(64) });
const identities = { flow: equipmentIdentity("b"), boxing: equipmentIdentity("c") };
const variant = (mode) => ({ variantId: `${mode}-variant`, chartId: `${mode}-chart`, mode, rulesetId: mode === "flow" ? "flow_colliders_v1" : "boxing_collider_v1", recipeId: null, modifierIds: [], ranked: false, localOnly: true, mapHash: hash(mode === "flow" ? "d" : "e"), scoreIdentityHash: hash(mode === "flow" ? "d" : "e"), provenance: { kind: "authored" } });
const flow = variant("flow"), boxing = variant("boxing");
const event = (owner, id, time) => ({ schema: "aerobeat/resolved_content_event", version: 3, eventId: id, variantId: owner.variantId, chartId: owner.chartId, centerTimestampMs: time, sourceEventIds: [`source-${id}`], ...(owner.mode === "flow" ? { type: "note", hand: "left", placement: 5 } : { type: "straight_left", spatialTarget: { targetCell: 5, acceptedSubcells: [], sourceCell: -1 } }) });
const profile = { schema: "aerobeat/prototype_tuning_identity", version: 1, profileId: "mixed-profile", profileVersion: "1", contentHash: "a".repeat(64), class: "between_run_ruleset", regenerationRequired: false };
const flowConfiguration = { packageId: "mixed-package", selectedVariant: flow, resolvedEvents: [event(flow, "flow-first", 1000), event(flow, "flow-inactive", 5000), event(flow, "flow-last", 9000)], profileIdentity: profile };
const boxingConfiguration = { packageId: "mixed-package", selectedVariant: boxing, resolvedEvents: [event(boxing, "boxing-inactive-first", 1000), event(boxing, "boxing-middle", 5000), event(boxing, "boxing-inactive-last", 9000)], profileIdentity: profile };
const plan = { variant: "mixed", initialState: { mode: "flow" }, transitions: [
  { id: "mixed:section:one", sourceCandidateId: "one", sourceCandidateKind: "section", cueTimeMs: 2500, cutTimeMs: 3000, authoredBeat: 6, state: { mode: "boxing" } },
  { id: "mixed:drop:two", sourceCandidateId: "two", sourceCandidateKind: "drop", cueTimeMs: 6500, cutTimeMs: 7000, authoredBeat: 14, state: { mode: "flow" } }
] };
const configuration = () => ({ plan, flowConfiguration, boxingConfiguration, equipmentConfigIdentities: identities });
const anchor = (name, measured, sx, sy) => ({ schema: "aerobeat/body_grid_anchor_snapshot", version: 1, anchor: name, calibrationId: "cal-1", measurementTimestampMs: measured, valid: true, confidence: 1, rawX: .5, rawY: .5, x: (sx + .5) / 4, y: (2.5 - sy) / 3, cell: 5, subcell: 20 });
const evidence = (id, t, left) => ({ schema: "aerobeat/gameplay_evidence_snapshot", version: 1, calibrationId: "cal-1", measuredSourceFrameId: id, measurementTimestampMs: t, provenance: "measured", activeBoxingActions: [], anchors: [anchor("nose", t, 3, 2), anchor("left_shoulder", t, 0, 0), anchor("right_shoulder", t, 3, 0), anchor("left_elbow", t, 0, 0), anchor("right_elbow", t, 3, 0), anchor("left_wrist", t, ...left), anchor("right_wrist", t, 3, 1)], entries: [] });
const input = (latest) => ({ sourceIdentity: "camera-a", calibration: { calibrationId: "cal-1", readiness: "countdown" }, tracking: { gameplayPaused: false, freshCalibrationRequired: false }, countdownFrozen: false, latestEvidence: latest, straightQualifications: [] });
const clock = (ms, playing) => ({ contextTimeSeconds: ms / 1000, positionSeconds: ms / 1000, playing });
function poses(sample, mode, identity = identities[mode]) {
  return ["left_wrist", "right_wrist"].map(role => {
    const wrist = sample.anchors.find(a => a.anchor === role);
    return { role, mode, anchor: { x: wrist.x * 4 - .5, y: 2.5 - wrist.y * 3, z: 0 }, scale: 1, orientation: { x: 0, y: 0, z: 0, w: 1 }, geometryIdentity: mode === "flow" ? "aerobeat/saber_capsule_v1" : "aerobeat/glove_obb_v1", configIdentity: identity };
  });
}
let sequence = 0;
function configured(overrides = {}) {
  const game = createAeroGameplaySessionCoordinator({ sessionId: `authored-${++sequence}`, countdownStepMs: 1 });
  game.configureAuthoredModePlan({ ...configuration(), ...overrides });
  return game;
}
function ready(headingPlan = null, game = configured()) {
  if (headingPlan) game.configureAuthoredHeadingPlan(headingPlan);
  game.advance({ timestampMs: 0, clock: clock(0, false), input: input(null) });
  assert.equal(game.requestStart(0).accepted, true);
  for (const t of [1, 2, 3]) game.advance({ timestampMs: t, clock: clock(0, false) });
  assert.equal(game.getSnapshot().session.state, "playing");
  return game;
}
const modeAt = (t) => t < 3000 || t >= 7000 ? "flow" : "boxing";
function wristAt(t) {
  for (const center of [1000, 5000, 9000]) if (Math.abs(t - center) <= 120) return [3 - 2 * Math.min(1, (t - center + 120) / 120), 1];
  return [3, 1];
}
function send(game, songMs, mode = modeAt(songMs), identity = identities[mode], wallMs = songMs) {
  const sample = evidence(`frame-${wallMs}-${songMs}`, wallMs, wristAt(songMs));
  return game.advance({ timestampMs: wallMs, clock: clock(songMs, true), input: input(sample), equipmentPoses: poses(sample, mode, identity) });
}
function play(game, from, to) { for (let t = from; t <= to; t += 16) send(game, t); }
const rows = (game) => game.getJudgements().map(j => [j.eventId, j.result]);
const initialSource = JSON.stringify(configuration());

// Actual hits survive both cuts and return to the original mode's partition.
{
  const game = ready();
  play(game, 4, 2996);
  const earned = JSON.stringify(game.getJudgements());
  assert.deepEqual(rows(game), [["flow-first", "hit"]]);
  send(game, 2999);
  assert.equal(game.getSnapshot().selectedVariant.mode, "flow");
  send(game, 3000);
  assert.equal(game.getSnapshot().selectedVariant.mode, "boxing");
  assert.equal(JSON.stringify(game.getJudgements()), earned);
  assert.equal(game.getSnapshot().session.calibrationId, "cal-1");
  play(game, 3016, 6992);
  send(game, 7000);
  assert.equal(game.getSnapshot().selectedVariant.mode, "flow");
  play(game, 7016, 10100);
  assert.deepEqual(rows(game), [["flow-first", "hit"], ["boxing-middle", "hit"], ["flow-last", "hit"]]);
  const partitions = game.getScorePartitions();
  assert.equal(partitions.length, 2);
  assert.equal(partitions.find(p => p.variantId === flow.variantId).hits, 2);
  assert.equal(partitions.find(p => p.variantId === boxing.variantId).hits, 1);
  assert.equal(partitions.find(p => p.variantId === flow.variantId).equipmentConfigIdentity.value, identities.flow.value);
  assert.equal(partitions.find(p => p.variantId === boxing.variantId).equipmentConfigIdentity.value, identities.boxing.value);
  assert.equal(JSON.stringify(configuration()), initialSource, "authored source charts and plan stay unchanged");
  game.destroy();
}

// An invalid incoming frame must not consume the cut or any old truth.
{
  const game = ready();
  play(game, 4, 2996);
  const before = JSON.stringify(game.getSnapshot());
  assert.throws(() => send(game, 3000, "flow"), { code: "equipment_poses_invalid" });
  assert.equal(JSON.stringify(game.getSnapshot()), before);
  assert.throws(() => send(game, 3000, "boxing", equipmentIdentity("f")), { code: "equipment_config_identity_locked" });
  assert.equal(JSON.stringify(game.getSnapshot()), before);
  send(game, 3000);
  assert.equal(game.getSnapshot().selectedVariant.mode, "boxing");
  play(game, 3016, 6992);
  const returning = JSON.stringify(game.getSnapshot());
  assert.throws(() => send(game, 7000, "flow", equipmentIdentity("f")), { code: "equipment_config_identity_locked" });
  assert.equal(JSON.stringify(game.getSnapshot()), returning);
  send(game, 7000);
  game.destroy();
}

// Skipping an entire mode segment still records real misses with its prebound
// identity. No contact is synthesized from the endpoint measurement.
{
  const game = ready();
  send(game, 8000);
  assert.equal(game.getSnapshot().selectedVariant.mode, "flow");
  assert.deepEqual(rows(game), [["flow-first", "miss"], ["boxing-middle", "miss"]]);
  const boxPartition = game.getScorePartitions().find(p => p.variantId === boxing.variantId);
  assert.equal(boxPartition.equipmentConfigIdentity.value, identities.boxing.value);
  play(game, 8016, 10100);
  assert.deepEqual(rows(game).at(-1), ["flow-last", "hit"]);
  game.destroy();
}

// Pause is not a hidden timeline seek. Explicit seeks use existing clean-scrub
// semantics and reconstruct the same mode in either direction; reset restarts.
{
  const game = ready();
  play(game, 4, 2996);
  game.pause(3000);
  game.advance({ timestampMs: 3500, clock: clock(4000, false) });
  assert.equal(game.getSnapshot().selectedVariant.mode, "flow");
  game.seekTo(4000);
  assert.equal(game.getSnapshot().selectedVariant.mode, "boxing");
  assert.equal(game.getJudgements().length, 0);
  game.seekTo(8000);
  assert.equal(game.getSnapshot().selectedVariant.mode, "flow");
  game.seekTo(0);
  assert.equal(game.getSnapshot().selectedVariant.mode, "flow");
  game.reset(4000);
  assert.equal(game.getSnapshot().selectedVariant.mode, "flow");
  assert.equal(game.getJudgements().length, 0);
  game.destroy();
}

// Configuration failures are transactional; ordinary configureContent exits the
// authored mode feature without changing the established same-mode swap API.
{
  const game = configured();
  const before = JSON.stringify(game.getSnapshot());
  assert.throws(() => game.configureAuthoredModePlan({ ...configuration(), boxingConfiguration: { ...boxingConfiguration, packageId: "different" } }));
  assert.equal(JSON.stringify(game.getSnapshot()), before);
  assert.throws(() => game.configureAuthoredModePlan({ ...configuration(), equipmentConfigIdentities: { flow: identities.flow } }));
  assert.equal(JSON.stringify(game.getSnapshot()), before);
  const unsafe = { ...plan, transitions: [{ ...plan.transitions[0], cueTimeMs: 900, cutTimeMs: 1000 }] };
  assert.throws(() => game.configureAuthoredModePlan({ ...configuration(), plan: unsafe }), "cut through an actual note window is unsafe");
  assert.equal(JSON.stringify(game.getSnapshot()), before);
  game.configureContent(flowConfiguration);
  assert.equal(game.getSnapshot().selectedVariant.mode, "flow");
  game.destroy();
}
// Hand-authored producer plans use their real authored candidate kind. Keep
// every other existing Mixed admission predicate and unknown-kind rejection.
{
  const manualMixed = { ...plan, transitions: plan.transitions.map((t, i) => ({ ...t, id: `mixed:authored:manual-${i}`, sourceCandidateId: `manual-${i}`, sourceCandidateKind: "authored" })) };
  const source = JSON.stringify(manualMixed);
  const game = configured({ plan: manualMixed });
  assert.equal(game.getSnapshot().authoredModePlan.currentMode, "flow");
  game.seekTo(3000); assert.equal(game.getSnapshot().authoredModePlan.currentMode, "boxing");
  game.seekTo(7000); assert.equal(game.getSnapshot().authoredModePlan.currentMode, "flow");
  const before = game.getSnapshot();
  const unknownKind = { ...manualMixed, transitions: manualMixed.transitions.map((t, i) => i === 0 ? { ...t, sourceCandidateKind: "unknown" } : t) };
  assert.throws(() => game.configureAuthoredModePlan({ ...configuration(), plan: unknownKind }), { code: "authored_mode_plan_invalid" });
  assert.equal(game.getSnapshot(), before, "unknown kind cannot partially replace a real manual Mixed plan");
  assert.equal(JSON.stringify(manualMixed), source);
  game.destroy();
}

// The actual closed ninety planner sequence, not a string heading or an
// effective-time alias. Reuse the measured Mixed fixtures above unchanged.
function ninety(cuts = [3000, 7000, 11000, 13000]) {
  const completeCuts = [...cuts];
  while (completeCuts.length % 4) completeCuts.push(20000 + completeCuts.length * 2000);
  return { variant: "ninety", initialState: { clockPosition: 12, headingDegrees: 0 }, transitions: completeCuts.map((cutTimeMs, i) => ({ id: `ninety:authored:section-${i}`, sourceCandidateId: `section-${i}`, sourceCandidateKind: "authored", cueTimeMs: cutTimeMs - 100, cutTimeMs, authoredBeat: cutTimeMs / 500, state: { clockPosition: [1, 2, 1, 12, 11, 10, 11, 12][i % 8], headingDegrees: [30, 60, 30, 0, 330, 300, 330, 0][i % 8] } })) };
}
const heading = game => game.getSnapshot().authoredHeadingPlan;
{
  const source = ninety();
  const beforeSource = JSON.stringify(source);
  const game = ready(source);
  assert.deepEqual(heading(game).currentState, { clockPosition: 12, headingDegrees: 0 });
  play(game, 4, 2996);
  send(game, 2999);
  assert.equal(heading(game).cursor, 0);
  const before = game.getSnapshot();
  assert.throws(() => send(game, 3000, "flow"), { code: "equipment_poses_invalid" });
  assert.equal(game.getSnapshot(), before, "invalid incoming equipment must not consume heading or mode cut");
  const earned = JSON.stringify(game.getJudgements());
  send(game, 3000);
  assert.deepEqual(heading(game).currentState, { clockPosition: 1, headingDegrees: 30 });
  assert.equal(heading(game).segmentStartMs, 3000);
  assert.equal(heading(game).nextTransition.cutTimeMs, 7000);
  assert.equal(JSON.stringify(game.getJudgements()), earned);
  assert.equal(game.getSnapshot().session.calibrationId, "cal-1");
  assert.equal(game.getSnapshot().saberWristHistory.left_wrist, null, "cut cannot bridge old projected wrist coordinates");
  play(game, 3016, 6992);
  send(game, 7000);
  play(game, 7016, 10100);
  assert.deepEqual(rows(game), [["flow-first", "hit"], ["boxing-middle", "hit"], ["flow-last", "hit"]]);
  assert.equal(game.getScorePartitions().length, 2);
  assert.equal(heading(game).currentState.headingDegrees, 60);
  assert.equal(JSON.stringify(source), beforeSource);
  assert.equal(Object.isFrozen(heading(game).currentState), true);
  game.seekTo(7000); assert.equal(heading(game).cursor, 2); assert.equal(game.getJudgements().length, 0);
  game.seekTo(6999); assert.equal(heading(game).cursor, 1);
  game.seekTo(2999); assert.equal(heading(game).cursor, 0);
  game.pause(10200);
  game.synchronizePausedClock({ timestampMs: 10201, clock: clock(7000, false) });
  assert.equal(heading(game).cursor, 2);
  game.synchronizePausedClock({ timestampMs: 10202, clock: clock(0, false) });
  assert.equal(heading(game).cursor, 0);
  game.requestStart(10203, { schema: "aerobeat/gameplay_session_start", version: 1, purpose: "play" }); assert.equal(heading(game).cursor, 0);
  game.reset(10204); assert.equal(heading(game).cursor, 0);
  game.configureAuthoredModePlan(configuration()); assert.equal(heading(game), null);
  game.configureAuthoredHeadingPlan(source);
  game.configureContent(flowConfiguration); assert.equal(heading(game), null);
  game.destroy();
}
{
  // Entirely skipped headings do not invent hits or drop selected events.
  const game = ready(ninety());
  send(game, 8000);
  assert.equal(heading(game).cursor, 2);
  assert.deepEqual(rows(game), [["flow-first", "miss"], ["boxing-middle", "miss"]]);
  game.destroy();
}
{
  const game = configured({ flowConfiguration: { ...flowConfiguration, resolvedEvents: [...flowConfiguration.resolvedEvents, event(flow, "inactive-at-heading-cut", 6500)] } });
  // The inactive Flow event exactly at 6500 is not a selected Mixed demand.
  // Boxing's selected note has expired, so this heading cut is genuinely safe.
  game.configureAuthoredHeadingPlan(ninety([6500]));
  const before = game.getSnapshot();
  const changedFirst = (fields) => ({ ...ninety(), transitions: ninety().transitions.map((t, i) => i === 0 ? { ...t, ...fields } : t) });
  for (const bad of [
    { ...ninety(), variant: "full-circle" },
    { ...ninety(), initialState: { clockPosition: "12", headingDegrees: 0 } },
    { ...ninety(), initialState: { clockPosition: 12, headingDegrees: 0, mode: "flow" } },
    { ...ninety(), effectiveTimeMs: 3000 },
    changedFirst({ state: { clockPosition: 1, headingDegrees: "30" } }),
    changedFirst({ cueTimeMs: 3001 }),
    changedFirst({ cutTimeMs: undefined }),
    changedFirst({ id: "noncanonical" }),
    changedFirst({ authoredBeat: Number.MAX_SAFE_INTEGER + 1 }),
    changedFirst({ authoredBeat: 15 }),
    { ...ninety(), transitions: ninety().transitions.slice(0, 1) },
    { ...ninety(), transitions: ninety().transitions.map((t, i) => i === 1 ? { ...t, id: ninety().transitions[0].id, sourceCandidateId: ninety().transitions[0].sourceCandidateId } : t) },
    ninety([3000, 3000]), ninety([1000]), ninety([2000]), ninety([4820]), ninety([6000])
  ]) {
    assert.throws(() => game.configureAuthoredHeadingPlan(bad));
    assert.equal(game.getSnapshot(), before, "bad heading plans reject transactionally");
  }
  // Single-mode charts enforce their own actual selected event windows.
  game.configureContent(flowConfiguration);
  assert.throws(() => game.configureAuthoredHeadingPlan(ninety([5000])), { code: "authored_heading_cut_unsafe" });
  game.configureAuthoredHeadingPlan(ninety([]));
  assert.equal(heading(game).nextTransition, null);
  game.destroy();
}
{
  // A heading-only cut must reset sweeps even when the mode remains Flow.
  const game = ready(ninety([2500, 6500]));
  play(game, 4, 2484);
  send(game, 2500, "flow");
  assert.equal(game.getSnapshot().selectedVariant.mode, "flow");
  assert.equal(heading(game).cursor, 1);
  assert.deepEqual(game.getSnapshot().saberWristHistory.left_wrist, [], "incoming Flow evidence sees no pre-cut history");
  assert.deepEqual(rows(game), [["flow-first", "hit"]]);
  assert.throws(() => game.configureAuthoredHeadingPlan(ninety()), { code: "authored_heading_plan_locked" });
  game.pause(2600);
  game.advance({ timestampMs: 2700, clock: clock(7000, false) });
  assert.equal(heading(game).cursor, 1, "ordinary paused advance cannot seek heading");
  game.destroy();
}
{
  const game = configured();
  const source = ninety([11000, 13000, 15000, 17000, 19000, 21000, 23000, 25000]);
  source.transitions[0].sourceCandidateId = "a".repeat(256);
  source.transitions[0].id = `ninety:authored:${source.transitions[0].sourceCandidateId}`;
  game.configureAuthoredHeadingPlan(source);
  for (const cut of source.transitions) {
    game.seekTo(cut.cutTimeMs);
    assert.deepEqual(heading(game).currentState, cut.state);
  }
  assert.equal(heading(game).currentState.headingDegrees, 0, "both complete clockwise and counterclockwise excursions return forward");
  assert.equal(heading(game).nextTransition, null);
  game.destroy();
}
// Approved native Start contract: optional per-plan duration and manual adjacent
// thirty-degree turns. These remain synthetic tests through the exported SDK.
const withCueDuration = (source, cueDurationMs) => ({ ...source, cueDurationMs, transitions: source.transitions.map(t => ({ ...t, cueTimeMs: t.cutTimeMs - cueDurationMs })) });
function manualHeadingRoute(positions, duration = 600) {
  const source = { variant: "ninety", initialState: { clockPosition: 12, headingDegrees: 0 }, transitions: positions.map((clockPosition, i) => ({ id: `ninety:authored:route-${i}`, sourceCandidateId: `route-${i}`, sourceCandidateKind: "authored", cueTimeMs: 0, cutTimeMs: 3000 + 4000 * i, authoredBeat: 6 + 8 * i, state: { clockPosition, headingDegrees: (clockPosition % 12) * 30 } })) };
  return withCueDuration(source, duration);
}
const detectedHeading = source => ({ ...source, transitions: source.transitions.map((t, i) => { const kind = i % 2 ? "drop" : "section"; return { ...t, id: `ninety:${kind}:detected-${i}`, sourceCandidateId: `detected-${i}`, sourceCandidateKind: kind }; }) });
{
  const timedMixed = withCueDuration(plan, 2400);
  const game = configured({ plan: timedMixed });
  const timedHeading = manualHeadingRoute([11, 12]);
  const source = JSON.stringify({ timedMixed, heading: timedHeading });
  game.configureAuthoredHeadingPlan(timedHeading);
  assert.equal(heading(game).nextTransition.cueTimeMs, 2400);
  game.seekTo(2999); assert.equal(heading(game).currentState.headingDegrees, 0);
  game.seekTo(3000);
  assert.equal(game.getSnapshot().authoredModePlan.currentMode, "boxing");
  assert.deepEqual(heading(game).currentState, { clockPosition: 11, headingDegrees: 330 });
  game.seekTo(7000);
  assert.equal(game.getSnapshot().authoredModePlan.currentMode, "flow");
  assert.deepEqual(heading(game).currentState, { clockPosition: 12, headingDegrees: 0 });
  assert.deepEqual(rows(game), [], "duration admission and seeks manufacture no judgements");
  assert.equal(JSON.stringify({ timedMixed, heading: timedHeading }), source);
  // Omission retains the pre-duration API for both plans.
  game.configureAuthoredModePlan(configuration());
  game.configureAuthoredHeadingPlan(ninety());
  assert.equal(heading(game).cursor, 0);
  game.destroy();
}
// Both closed plan boundaries reject malformed duration data transactionally.
for (const kind of ["mixed", "heading"]) {
  const valid = kind === "mixed" ? withCueDuration(plan, 2400) : manualHeadingRoute([11, 12]);
  const game = configured();
  const configure = source => kind === "mixed" ? game.configureAuthoredModePlan({ ...configuration(), plan: source }) : game.configureAuthoredHeadingPlan(source);
  configure(withCueDuration(valid, 0.5)); // finite-positive is not integer-only
  configure({ ...valid, transitions: valid.transitions.map(t => ({ ...t, cueTimeMs: t.cueTimeMs + 0.0000005 })) }); // sub-microsecond arithmetic drift
  configure(valid);
  const before = game.getSnapshot();
  const malformed = [-1, 0, Infinity, -Infinity, NaN, "600", undefined].map(cueDurationMs => ({ ...valid, cueDurationMs }));
  malformed.push({ ...valid, transitions: valid.transitions.map((t, i) => i === 0 ? { ...t, cueTimeMs: t.cueTimeMs + 1 } : t) });
  malformed.push({ ...valid, transitions: valid.transitions.map((t, i) => i === 1 ? { ...t, cueTimeMs: t.cueTimeMs - 1 } : t) });
  malformed.push({ ...valid, transitions: valid.transitions.map((t, i) => i === 0 ? { ...t, cueTimeMs: t.cueTimeMs + 0.000002 } : t) });
  malformed.push({ ...valid, unapprovedField: true });
  malformed.push({ ...valid, [Symbol("unapproved")]: true });
  let getterCalls = 0;
  const accessor = { ...valid };
  Object.defineProperty(accessor, "cueDurationMs", { enumerable: true, get() { getterCalls += 1; return valid.cueDurationMs; } });
  malformed.push(accessor);
  for (const bad of malformed) {
    assert.throws(() => configure(bad), `${kind} malformed duration/closed field must reject`);
    assert.equal(game.getSnapshot(), before, `${kind} rejection must preserve exact published snapshot`);
  }
  assert.equal(getterCalls, 0, "closed plan admission must never execute a duration accessor");
  // A valid duration must not bypass the existing selected-event safety guard.
  const unsafe = kind === "mixed" ? withCueDuration({ ...plan, transitions: [{ ...plan.transitions[0], cutTimeMs: 1000 }] }, 600) : { ...manualHeadingRoute([11, 12]), transitions: manualHeadingRoute([11, 12]).transitions.map((t, i) => i === 0 ? { ...t, cutTimeMs: 1000, cueTimeMs: 400 } : t) };
  assert.throws(() => configure(unsafe), { code: kind === "mixed" ? "authored_mode_cut_unsafe" : "authored_heading_cut_unsafe" });
  assert.equal(game.getSnapshot(), before);
  game.destroy();
}
{
  const game = configured();
  for (const route of [[11, 12], [11, 10, 11, 12], [1, 12], [1, 2, 1, 12], [11, 12, 1, 12]]) {
    const source = manualHeadingRoute(route);
    game.configureAuthoredHeadingPlan(source);
    for (const t of source.transitions) {
      game.seekTo(t.cutTimeMs);
      assert.deepEqual(heading(game).currentState, t.state);
    }
    assert.equal(heading(game).currentState.clockPosition, 12);
  }
  const detected = detectedHeading(ninety());
  game.configureAuthoredHeadingPlan(detected);
  const mixedKinds = { ...detected, transitions: detected.transitions.map((t, i) => i === 0 ? { ...t, id: `ninety:authored:${t.sourceCandidateId}`, sourceCandidateKind: "authored" } : t) };
  game.configureAuthoredHeadingPlan(mixedKinds); // any detected kind keeps legacy canonical rules
  for (const transition of mixedKinds.transitions) {
    game.seekTo(transition.cutTimeMs);
    assert.deepEqual(heading(game).currentState, transition.state, "legacy mixed-kind canonical route remains a valid seek control");
  }
  const before = game.getSnapshot();
  const mixedLeftRoute = detectedHeading(manualHeadingRoute([11, 10, 11, 12]));
  mixedLeftRoute.transitions[0] = { ...mixedLeftRoute.transitions[0], id: `ninety:authored:${mixedLeftRoute.transitions[0].sourceCandidateId}`, sourceCandidateKind: "authored" };
  const mixedTwoCut = detectedHeading(manualHeadingRoute([11, 12]));
  mixedTwoCut.transitions[0] = { ...mixedTwoCut.transitions[0], id: `ninety:authored:${mixedTwoCut.transitions[0].sourceCandidateId}`, sourceCandidateKind: "authored" };
  const badRoutes = [
    manualHeadingRoute([10, 12]), // sixty-degree leap from forward
    manualHeadingRoute([11, 10, 9, 10, 11, 12]), // outside approved sector
    manualHeadingRoute([1, 2, 3, 2, 1, 12]), // opposite sector overflow
    manualHeadingRoute([11]), // not returned forward
    manualHeadingRoute([12]), // no adjacent thirty-degree step
    detectedHeading(manualHeadingRoute([11, 12])), // detected cannot use a two-cut manual route
    detectedHeading(manualHeadingRoute([11, 10, 11, 12])), // detected retains canonical right-first route
    mixedLeftRoute,
    mixedTwoCut
  ];
  for (const bad of badRoutes) {
    assert.throws(() => game.configureAuthoredHeadingPlan(bad), { code: "authored_heading_plan_invalid" }, `reject route ${JSON.stringify(bad.transitions.map(t => [t.sourceCandidateKind, t.state.clockPosition]))}`);
    assert.equal(game.getSnapshot(), before, "bad route admission must be transactional");
  }
  game.destroy();
}
// Synthetic closed full-circle records follow the producer's numeric stateAt
// sequence. They are SDK regressions, not generated musical positives.
function fullCircle(count = 12, kind = "authored", firstCut = 3000) {
  return withCueDuration({ variant: "full-circle", initialState: { clockPosition: 12, headingDegrees: 0 }, transitions: Array.from({ length: count }, (_, i) => {
    const position = (i + 1) % 12;
    const cutTimeMs = firstCut + i * 4000;
    const sourceCandidateKind = kind === "detected" ? (i % 2 ? "drop" : "section") : kind;
    return { id: `full-circle:${sourceCandidateKind}:circle-${i}`, sourceCandidateId: `circle-${i}`, sourceCandidateKind, cueTimeMs: 0, cutTimeMs, authoredBeat: cutTimeMs / 500, state: { clockPosition: position || 12, headingDegrees: position * 30 } };
  }) }, 600);
}
// R2 binding exposed stale retired-leg predicates. Exercise supported demands
// through the exported API; retain inclusive early/late rejection, not a bypass.
for (const kind of ["boxing-knee-punch", "flow-bomb"]) {
  const owner = kind === "boxing-knee-punch" ? { ...boxing, rulesetId: "boxing_collider_knee_v1" } : flow;
  const target = kind === "boxing-knee-punch" ? event(owner, kind, 1000) : { ...event(owner, kind, 1000), type: "bomb", hand: "none" };
  const game = createAeroGameplaySessionCoordinator({ sessionId: `authored-retired-predicate-${kind}` });
  game.configureContent({ packageId: "mixed-package", selectedVariant: owner, resolvedEvents: [target], profileIdentity: profile });
  assert.doesNotThrow(() => game.configureAuthoredHeadingPlan(fullCircle()), `${kind} safe route must reach native admission`);
  const before = game.getSnapshot();
  const endMs = kind === "boxing-knee-punch" ? 2000 : 1180;
  for (const cut of [820, 1000, endMs]) {
    assert.throws(() => game.configureAuthoredHeadingPlan(fullCircle(12, "authored", cut)), { code: "authored_heading_cut_unsafe" });
    assert.equal(game.getSnapshot(), before, `${kind} unsafe rejection remains transactional`);
  }
  for (const cut of [819.999, endMs + .001]) game.configureAuthoredHeadingPlan(fullCircle(12, "authored", cut));
  game.destroy();
}
for (const count of [0, 12, 24]) for (const kind of ["authored", "detected"]) {
  const source = fullCircle(count, kind);
  const original = JSON.stringify(source);
  const game = configured();
  game.configureAuthoredHeadingPlan(source);
  assert.equal(heading(game).variant, "full-circle");
  assert.deepEqual(heading(game).currentState, { clockPosition: 12, headingDegrees: 0 });
  for (const [i, cut] of source.transitions.entries()) {
    game.seekTo(cut.cutTimeMs - 1); assert.equal(heading(game).cursor, i);
    game.seekTo(cut.cutTimeMs);
    assert.equal(heading(game).cursor, i + 1);
    assert.deepEqual(heading(game).currentState, cut.state);
    assert.equal(heading(game).segmentStartMs, cut.cutTimeMs);
  }
  assert.equal(heading(game).nextTransition, null);
  assert.deepEqual(heading(game).currentState, { clockPosition: 12, headingDegrees: 0 });
  game.seekTo(0); assert.equal(heading(game).cursor, 0);
  assert.deepEqual(rows(game), []);
  assert.equal(JSON.stringify(source), original);
  game.configureAuthoredModePlan(configuration()); assert.equal(heading(game), null);
  game.configureAuthoredHeadingPlan(source);
  game.configureContent(flowConfiguration); assert.equal(heading(game), null);
  game.configureAuthoredHeadingPlan(source); // same API also works without Mixed
  game.reset(0); assert.equal(heading(game).cursor, 0);
  assert.equal(heading(game).variant, "full-circle");
  game.destroy();
}
{
  const valid = fullCircle();
  const game = configured();
  game.configureAuthoredHeadingPlan(valid);
  const before = game.getSnapshot();
  const changed = fields => ({ ...valid, transitions: valid.transitions.map((t, i) => i === 0 ? { ...t, ...fields } : t) });
  const badRoutes = [
    ...[1, 4, 11, 13, 23].map(count => fullCircle(count)),
    { ...valid, variant: "full_circle" },
    { ...valid, initialState: { clockPosition: 1, headingDegrees: 30 } },
    changed({ state: { clockPosition: 2, headingDegrees: 60 } }),
    changed({ state: { clockPosition: 11, headingDegrees: 330 } }),
    changed({ state: { clockPosition: "1", headingDegrees: 30 } }),
    changed({ state: { clockPosition: 1, headingDegrees: "30" } }),
    changed({ id: "ninety:authored:circle-0" }),
    changed({ id: "full-circle:authored:other-candidate" }),
    changed({ sourceCandidateKind: "unknown", id: "full-circle:unknown:circle-0" }),
    changed({ cueTimeMs: 2401 }), changed({ cutTimeMs: undefined }),
    changed({ authoredBeat: 15 }), changed({ cutTimeMs: 7000, cueTimeMs: 6400 }),
    { ...valid, cueDurationMs: 0 }, { ...valid, effectiveTimeMs: 3000 },
    { ...valid, transitions: valid.transitions.map((t, i) => ({ ...t, state: { clockPosition: i % 2 ? 12 : 1, headingDegrees: i % 2 ? 0 : 30 } })) }, // adjacent but no full rotation
    { ...valid, transitions: valid.transitions.map((t, i) => ({ ...t, state: { clockPosition: 12 - (i + 1) % 12, headingDegrees: (12 - (i + 1) % 12) % 12 * 30 } })) } // reverse rotation
  ];
  for (const bad of badRoutes) {
    assert.throws(() => game.configureAuthoredHeadingPlan(bad), { code: "authored_heading_plan_invalid" });
    assert.equal(game.getSnapshot(), before);
  }
  for (const cut of [1000, 2000, 4820, 6000]) {
    assert.throws(() => game.configureAuthoredHeadingPlan(fullCircle(12, "authored", cut)), { code: "authored_heading_cut_unsafe" });
    assert.equal(game.getSnapshot(), before);
  }
  game.configureContent(flowConfiguration);
  assert.throws(() => game.configureAuthoredHeadingPlan(fullCircle(12, "authored", 5000)), { code: "authored_heading_cut_unsafe" });
  game.destroy();
}
{
  const game = ready(fullCircle());
  play(game, 4, 2996);
  const before = game.getSnapshot();
  assert.throws(() => send(game, 3000, "flow"), { code: "equipment_poses_invalid" });
  assert.equal(game.getSnapshot(), before);
  const earned = JSON.stringify(game.getJudgements());
  send(game, 3000);
  assert.equal(heading(game).variant, "full-circle");
  assert.equal(heading(game).cursor, 1);
  assert.equal(JSON.stringify(game.getJudgements()), earned);
  assert.equal(game.getSnapshot().saberWristHistory.left_wrist, null);
  assert.throws(() => game.configureAuthoredHeadingPlan(fullCircle()), { code: "authored_heading_plan_locked" });
  send(game, 16000); // skip Boxing and several heading segments without contact
  assert.equal(heading(game).cursor, 4);
  assert.deepEqual(rows(game), [["flow-first", "hit"], ["boxing-middle", "miss"], ["flow-last", "miss"]]);
  assert.equal(game.getSnapshot().session.calibrationId, "cal-1");
  game.pause(16001);
  assert.throws(() => game.configureAuthoredHeadingPlan(fullCircle()), { code: "authored_heading_plan_locked" });
  game.advance({ timestampMs: 16002, clock: clock(47000, false) });
  assert.equal(heading(game).cursor, 4, "paused clock advance is not a seek");
  game.seekTo(47000); assert.equal(heading(game).cursor, 12);
  assert.deepEqual(heading(game).currentState, { clockPosition: 12, headingDegrees: 0 });
  assert.deepEqual(rows(game), []);
  game.seekTo(7000); assert.equal(heading(game).cursor, 2);
  game.seekTo(2999); assert.equal(heading(game).cursor, 0);
  game.synchronizePausedClock({ timestampMs: 16003, clock: clock(11000, false) });
  assert.equal(heading(game).cursor, 3);
  game.requestStart(16004, { schema: "aerobeat/gameplay_session_start", version: 1, purpose: "play" }); assert.equal(heading(game).cursor, 0);
  game.reset(16005); assert.equal(heading(game).cursor, 0);
  game.destroy();
}
// Lane turns reuse the actual coordinator and Mixed fixtures, not a second player.
// Six cuts contain each signed angle, with wraparound and independent warnings.
function laneTurns(positions = [1, 3, 12, 11, 9, 12], firstCut = 3000) {
  return { variant: "lane-turns", initialState: { clockPosition: 12, headingDegrees: 0 }, transitions: positions.map((clockPosition, i) => {
    const cutTimeMs = firstCut + i * 4000;
    const sourceCandidateKind = ["authored", "section", "drop"][i % 3];
    return { id: `lane-turns:${sourceCandidateKind}:lane-${i}`, sourceCandidateId: `lane-${i}`, sourceCandidateKind, cueTimeMs: cutTimeMs - [100, 600, 1500, .5][i % 4], cutTimeMs, authoredBeat: i + 1, state: { clockPosition, headingDegrees: clockPosition % 12 * 30 } };
  }) };
}
{
  const source = laneTurns();
  const original = JSON.stringify(source);
  let previous = 0;
  assert.deepEqual(source.transitions.map(t => {
    const next = t.state.headingDegrees;
    const delta = (next - previous + 540) % 360 - 180;
    previous = next; return delta;
  }), [30, 60, -90, -30, -60, 90]);
  const game = configured();
  for (const route of [source, laneTurns([]), laneTurns([3, 6, 9, 12]), laneTurns([9, 6, 3, 12]), laneTurns([11, 1, 12])]) {
    game.configureAuthoredHeadingPlan(route);
    assert.equal(heading(game).variant, "lane-turns");
    for (const [i, cut] of route.transitions.entries()) {
      game.seekTo(cut.cutTimeMs - .001); assert.equal(heading(game).cursor, i);
      assert.equal(heading(game).nextTransition.cueTimeMs, cut.cueTimeMs);
      game.seekTo(cut.cutTimeMs); assert.equal(heading(game).cursor, i + 1);
      assert.deepEqual(heading(game).currentState, cut.state);
      assert.equal(heading(game).segmentStartMs, cut.cutTimeMs);
    }
    assert.equal(heading(game).nextTransition, null);
    assert.equal(heading(game).currentState.clockPosition, 12);
    game.seekTo(0); assert.equal(heading(game).cursor, 0);
  }
  assert.equal(JSON.stringify(source), original);
  game.destroy();
}
{
  const game = configured();
  const valid = laneTurns();
  game.configureAuthoredHeadingPlan(valid);
  const before = game.getSnapshot();
  const changed = fields => ({ ...valid, transitions: valid.transitions.map((t, i) => i === 0 ? { ...t, ...fields } : t) });
  for (const bad of [
    laneTurns([12]), laneTurns([4, 12]), laneTurns([1]), // zero /120 /not forward
    { ...valid, initialState: { clockPosition: 1, headingDegrees: 30 } },
    changed({ state: { clockPosition: 1, headingDegrees: 60 } }),
    changed({ state: { clockPosition: "1", headingDegrees: 30 } }),
    changed({ state: { clockPosition: 1, headingDegrees: "30" } }),
    changed({ state: { clockPosition: 13, headingDegrees: 390 } }),
    changed({ state: { clockPosition: 1, headingDegrees: 30, angle: 30 } }),
    ...[600, 0, undefined].map(cueDurationMs => ({ ...valid, cueDurationMs })),
    { ...valid, schemaVersion: 4 }, { ...valid, graceMs: 1500 },
    changed({ angle: 30 }), changed({ graceMs: 1500 }),
    changed({ cueTimeMs: 3000 }), changed({ cueTimeMs: 3001 }),
    changed({ id: "ninety:authored:lane-0" }),
    changed({ sourceCandidateKind: "unknown", id: "lane-turns:unknown:lane-0" }),
    { ...valid, transitions: valid.transitions.map((t, i) => i === 1 ? { ...t, cutTimeMs: 3000 } : t) },
    { ...valid, transitions: valid.transitions.map((t, i) => i === 1 ? { ...t, authoredBeat: 1 } : t) },
    { ...valid, transitions: [valid.transitions[0], valid.transitions[0]] }
  ]) {
    assert.throws(() => game.configureAuthoredHeadingPlan(bad), { code: "authored_heading_plan_invalid" });
    assert.equal(game.getSnapshot(), before, "lane rejection is transactional");
  }
  // Native inclusive early180/late1000 still applies to selected charts only.
  for (const cut of [820, 1000, 2000, 4820, 5000, 6000]) {
    assert.throws(() => game.configureAuthoredHeadingPlan(laneTurns(undefined, cut)), { code: "authored_heading_cut_unsafe" });
    assert.equal(game.getSnapshot(), before);
  }
  game.configureAuthoredHeadingPlan(laneTurns(undefined, 2000.001));
  game.configureContent(flowConfiguration);
  assert.throws(() => game.configureAuthoredHeadingPlan(laneTurns(undefined, 5000)), { code: "authored_heading_cut_unsafe" });
  game.destroy();
}
{
  const game = ready(laneTurns());
  play(game, 4, 2996);
  const before = game.getSnapshot();
  assert.throws(() => send(game, 3000, "flow"), { code: "equipment_poses_invalid" });
  assert.equal(game.getSnapshot(), before);
  const earned = JSON.stringify(game.getJudgements());
  send(game, 3000);
  assert.equal(heading(game).cursor, 1);
  assert.equal(JSON.stringify(game.getJudgements()), earned);
  assert.equal(game.getSnapshot().saberWristHistory.left_wrist, null);
  assert.throws(() => game.configureAuthoredHeadingPlan(laneTurns()), { code: "authored_heading_plan_locked" });
  send(game, 16000);
  assert.equal(heading(game).cursor, 4);
  assert.deepEqual(rows(game), [["flow-first", "hit"], ["boxing-middle", "miss"], ["flow-last", "miss"]]);
  assert.equal(game.getSnapshot().session.calibrationId, "cal-1");
  game.pause(16001);
  game.advance({ timestampMs: 16002, clock: clock(23000, false) });
  assert.equal(heading(game).cursor, 4);
  assert.throws(() => game.configureAuthoredHeadingPlan(laneTurns()), { code: "authored_heading_plan_locked" });
  game.seekTo(23000); assert.equal(heading(game).cursor, 6); assert.deepEqual(rows(game), []);
  game.seekTo(6999); assert.equal(heading(game).cursor, 1);
  game.synchronizePausedClock({ timestampMs: 16003, clock: clock(11000, false) });
  assert.equal(heading(game).cursor, 3);
  game.requestStart(16004, { schema: "aerobeat/gameplay_session_start", version: 1, purpose: "play" });
  assert.equal(heading(game).cursor, 0);
  game.reset(16005); assert.equal(heading(game).cursor, 0);
  game.configureAuthoredModePlan(configuration()); assert.equal(heading(game), null);
  game.configureAuthoredHeadingPlan(laneTurns());
  game.configureContent(flowConfiguration); assert.equal(heading(game), null);
  game.destroy();
}
// Auto changes future charts, never the locked Mixed or 360 schedule.
{
  const nextFlow = { ...flow, variantId: "flow-next", chartId: "flow-chart-next", mapHash: hash("1"), scoreIdentityHash: hash("1") };
  const nextBoxing = { ...boxing, variantId: "boxing-next", chartId: "boxing-chart-next", mapHash: hash("2"), scoreIdentityHash: hash("2") };
  const swap = {
    switchAtMs: 3000, spawnLeadMs: 1499,
    flowConfiguration: { ...flowConfiguration, selectedVariant: nextFlow, resolvedEvents: [event(nextFlow, "past", 1000), event(nextFlow, "new-flow", 9000)] },
    boxingConfiguration: { ...boxingConfiguration, selectedVariant: nextBoxing, resolvedEvents: [event(nextBoxing, "new-boxing", 5000)] }
  };
  const route = fullCircle(12, "authored", 4000);
  const game = ready(route);
  play(game, 4, 1492);
  send(game, 1500);
  const before = game.getSnapshot();
  const earned = game.getScorePartitions();
  assert.deepEqual(rows(game), [["flow-first", "hit"]]);
  const after = game.applyAuthoredChartSwap(swap);
  assert.equal(after, game.getSnapshot());
  for (const key of ["session", "selectedVariant", "authoredModePlan", "authoredHeadingPlan", "judgements", "scoringSettings", "profileIdentity"]) assert.deepEqual(after[key], before[key], key);
  assert.deepEqual(game.getScorePartitions(), earned);
  play(game, 1516, 2999);
  send(game, 2999);
  assert.equal(game.getSnapshot().selectedVariant.variantId, flow.variantId);
  send(game, 3000);
  assert.equal(game.getSnapshot().selectedVariant.variantId, nextBoxing.variantId);
  assert.equal(heading(game).cursor, 0);
  play(game, 3016, 6992);
  assert.equal(heading(game).cursor, 1);
  send(game, 7000);
  assert.equal(game.getSnapshot().selectedVariant.variantId, nextFlow.variantId);
  play(game, 7016, 10100);
  assert.equal(heading(game).cursor, 2);
  assert.deepEqual(rows(game), [["flow-first", "hit"], ["new-boxing", "hit"], ["new-flow", "hit"]]);
  assert.deepEqual(game.getJudgements()[0], before.judgements[0]);
  for (const partition of game.getScorePartitions()) {
    assert.deepEqual(partition.equipmentConfigIdentity, partition.rulesetId === boxing.rulesetId ? identities.boxing : identities.flow);
    assert.deepEqual(partition.scoringSettings, before.scoringSettings);
  }
  game.destroy();

  function refuse(target, changes, reason) {
    const snapshot = target.getSnapshot(), scores = target.getScorePartitions();
    assert.throws(() => target.applyAuthoredChartSwap({ ...swap, ...changes }), reason);
    assert.equal(target.getSnapshot(), snapshot, reason);
    assert.deepEqual(target.getScorePartitions(), scores, reason);
  }
  const original = ready(route);
  play(original, 4, 1492);
  send(original, 1500);
  refuse(original, { spawnLeadMs: 1500 }, "exact lead boundary");
  refuse(original, { spawnLeadMs: 1501 }, "inside lead");
  refuse(original, { switchAtMs: 3001 }, "not a mode cut");
  refuse(original, { switchAtMs: 4000 }, "heading-only cut");
  refuse(original, { flowConfiguration: { ...swap.flowConfiguration, scoringSettings: { hitPoints: 2, missPenalty: 0, comboBonusPerHit: 0 } } }, "changed scoring");
  for (const [id, time] of [["mode-overlap", 3000], ["heading-overlap", 4000], ["flow-first", 5000]]) {
    refuse(original, { boxingConfiguration: { ...swap.boxingConfiguration, resolvedEvents: [event(nextBoxing, id, time)] } }, `unsafe or retained ID: ${id}`);
  }
  // A stale future segment would not necessarily show in the current snapshot.
  play(original, 1516, 10100);
  assert.deepEqual(rows(original), [["flow-first", "hit"], ["boxing-middle", "hit"], ["flow-last", "hit"]]);
  original.destroy();
  const paused = ready();
  paused.pause(4);
  refuse(paused, {}, "paused Mixed");
  paused.destroy();
  const single = configured();
  single.configureContent(flowConfiguration);
  refuse(ready(null, single), {}, "playing single mode");
  single.destroy();
}
console.log("Authored Mixed and heading coordinator checks passed: live chart swaps, hits/partitions, cuts/history reset, strict admission, full-demand safety, skipped misses, seek/restart, cue durations, legacy ninety/full-circle routes and lane-turns signed30/60/90 with variable warnings.");
