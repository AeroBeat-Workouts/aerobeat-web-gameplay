// @ts-check
import assert from "node:assert/strict";
import { test } from "node:test";
import { isGameplayJudgement } from "@aerobeat/web-contracts";
import { createAeroGameplaySessionCoordinator, getKneeHandSequenceView, createKneeHandSequenceConfig, createKneeHandSequenceState } from "../src/index.js";

// Synthetic explicit source fixtures; none of these times/tolerances are device defaults.
const hash = value => ({ schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: value.repeat(64) });
const equipmentIdentity = { schema: "aerobeat/equipment_config_identity", version: 1, algorithm: "sha256", value: "b".repeat(64) };
const variant = (knee = true) => ({ variantId: "derived-chart", chartId: "normal-chart", mode: "boxing", rulesetId: "boxing_collider_v1", recipeId: null, ranked: false, localOnly: true, modifierIds: knee ? ["knee_drop_upper_body_v1"] : [], mapHash: hash("a"), scoreIdentityHash: hash(knee ? "c" : "a") });
const phases = { prepareStartMs: 100, holdStartMs: 300, descentStartMs: 600, contactMs: 1000, recoveryEndMs: 1200 };
const tolerances = { trails: { left: [{ x: 1, y: 2 }, { x: 1, y: 1 }, { x: 1, y: 0 }], right: [{ x: 2, y: 2 }, { x: 2, y: 1 }, { x: 2, y: 0 }] }, holdDurationMs: 200, contactToleranceMs: 50, freshnessMs: 80, maxSampleGapMs: 100, minimumConfidence: .5, acquisitionRadius: .1, pathRadius: .1, terminalRadius: .1, maxProgressStep: .3, backtrackTolerance: .05, terminalProgress: .95 };
const action = (hands = ["left", "right"], id = "planner-stable-drop-left") => ({ schema: "aerobeat/resolved_content_event", version: 3, eventId: id, chartId: "normal-chart", variantId: "derived-chart", centerTimestampMs: phases.contactMs, type: "knee_drop_left", endpointSide: "left", placement: { kind: "calibrated_upper_reach", side: "left" }, hands, phases: { ...phases }, kneeHandSequence: structuredClone(tolerances) });
const punch = () => ({ schema: "aerobeat/resolved_content_event", version: 3, eventId: "normal-punch", chartId: "normal-chart", variantId: "derived-chart", centerTimestampMs: 1600, type: "straight_left", spatialTarget: { targetCell: 5, acceptedSubcells: [], sourceCell: -1 } });
const configuration = (events, knee = true) => ({ packageId: "actual-selected-package", selectedVariant: variant(knee), resolvedEvents: events });
const clock = (t, playing = true) => ({ positionSeconds: t / 1000, contextTimeSeconds: t / 1000, playing });
const anchor = (name, t, x, y, cal) => ({ schema: "aerobeat/body_grid_anchor_snapshot", version: 1, anchor: name, calibrationId: cal, measurementTimestampMs: t, valid: true, confidence: 1, rawX: .5, rawY: .5, x: (x + .5) / 4, y: (2.5 - y) / 3, cell: 5, subcell: 20 });
function evidence(song, y = 2, options = {}) {
  const t = song + 10; const cal = options.calibrationId ?? "cal";
  return { schema: "aerobeat/gameplay_evidence_snapshot", version: 1, calibrationId: cal, measuredSourceFrameId: options.id ?? `f${song}`, measurementTimestampMs: t, provenance: "measured", activeBoxingActions: [], entries: [], anchors: [anchor("nose", t, 1.5, 1, cal), anchor("left_shoulder", t, 0, 1, cal), anchor("right_shoulder", t, 3, 1, cal), anchor("left_elbow", t, 0, 1, cal), anchor("right_elbow", t, 3, 1, cal), anchor("left_wrist", t, options.leftX ?? 1, y, cal), anchor("right_wrist", t, options.rightX ?? 2, y, cal)] };
}
function input(sample, options = {}) { return { sourceIdentity: options.sourceIdentity ?? "camera", calibration: { calibrationId: options.calibrationId ?? sample?.calibrationId ?? "cal", readiness: "countdown" }, tracking: { gameplayPaused: options.loss === true, freshCalibrationRequired: options.loss === true }, countdownFrozen: false, latestEvidence: sample, straightQualifications: [] }; }
function poses(sample) { return ["left_wrist", "right_wrist"].filter(role => sample.anchors.some(a => a.anchor === role)).map(role => { const a = sample.anchors.find(a => a.anchor === role); return { role, mode: "boxing", anchor: { x: 4 * a.x - .5, y: 2.5 - 3 * a.y, z: 0 }, scale: 1, orientation: { x: 0, y: 0, z: 0, w: 1 }, geometryIdentity: "aerobeat/glove_obb_v1", configIdentity: equipmentIdentity }; }); }
function ready(events = [action()], knee = true, modifiers = []) {
  const c = createAeroGameplaySessionCoordinator({ sessionId: "knee-real-coordinator", countdownStepMs: 1 });
  const config = configuration(events, knee);
  if (modifiers.length > 0) {
    config.selectedVariant.modifierIds = [...config.selectedVariant.modifierIds, ...modifiers].sort();
    config.selectedVariant.scoreIdentityHash = hash("d");
  }
  c.configureContent(config);
  c.advance({ timestampMs: 0, clock: clock(0, false), input: input(null) });
  assert.equal(c.requestStart(0).accepted, true);
  for (const t of [1, 2, 3]) c.advance({ timestampMs: t, clock: clock(0, false) });
  assert.equal(c.getSnapshot().session.state, "playing"); return c;
}
function send(c, song, y = 2, options = {}) {
  const sample = evidence(song, y, options); const age = options.age ?? 0;
  if (options.onlyHand) sample.anchors = sample.anchors.filter(a => !a.anchor.endsWith("_wrist") || a.anchor === `${options.onlyHand}_wrist`);
  c.advance({ timestampMs: song + 10 + age, clock: clock(song + age), input: input(sample, options), equipmentPoses: poses(sample) });
  return sample;
}
function hold(c) { for (const t of [100, 200, 300, 400, 500]) send(c, t); }
function descend(c, options = {}) { for (const [t, y] of [[600, 2], [700, 1.5], [800, 1], [900, .5], [1000, 0]]) send(c, t, y, options); }
const results = c => c.getJudgements().map(j => [j.eventId, j.result]);
function assertFutureRow(c, hands = ["left", "right"]) {
  const rows = c.getSnapshot().kneeHandSequences;
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].phases, phases);
  assert.equal(rows[0].endpointSide, "left");
  assert.equal(rows[0].view.contactTimeMs, null);
  assert.equal(rows[0].view.active, false, "metadata must not open native acquisition");
  assert.equal(rows[0].view.cuePhase, "inactive");
  assert.deepEqual(Object.keys(rows[0].view.hands).sort(), [...hands].sort());
  for (const hand of hands) assert.equal(rows[0].view.hands[hand].actualPosition, null, "no invented arm frame");
}

test("real future native rows expose exact frozen authored timing before preparation in Flow and Boxing", () => {
  for (const mode of ["flow", "boxing"]) for (const hands of [["left", "right"], ["left"], ["right"]]) {
    const e = action(hands), c = createAeroGameplaySessionCoordinator();
    const config = configuration([e]);
    config.selectedVariant = { ...config.selectedVariant, mode, rulesetId: mode === "flow" ? "flow_colliders_v1" : "boxing_collider_v1" };
    c.configureContent(config);
    assertFutureRow(c, hands);
    const row = c.getSnapshot().kneeHandSequences[0];
    const native = createKneeHandSequenceConfig({ ...e.kneeHandSequence, hands, phases: e.phases });
    assert.deepEqual(row.trails, native.trails);
    assert.deepEqual(row.view, getKneeHandSequenceView(native, createKneeHandSequenceState(), 0));
    assert.ok(Object.isFrozen(row.phases));
    assert.deepEqual(Object.keys(row.phases).sort(), Object.keys(phases).sort());
    assert.deepEqual(c.getJudgements(), []);
    assertFutureRow(c, hands);
    c.destroy(); assert.deepEqual(c.getSnapshot().kneeHandSequences, []);
  }
});

// Combined SDK boundary: retain the canonical knee fixture and its normal score
// route while the audio clock selects immutable Flow/Boxing segments.
const flowIdentity = { ...equipmentIdentity, value: "e".repeat(64) };
const mixedPlan = { variant: "mixed", initialState: { mode: "flow" }, transitions: [
  { id: "enter-boxing", sourceCandidateId: "section-a", sourceCandidateKind: "section", cueTimeMs: 25, cutTimeMs: 50, authoredBeat: 1, state: { mode: "boxing" } },
  { id: "return-flow", sourceCandidateId: "section-b", sourceCandidateKind: "section", cueTimeMs: 1250, cutTimeMs: 1300, authoredBeat: 2, state: { mode: "flow" } }
] };
function mixedConfiguration(hands = ["left", "right"], modifiers = []) {
  const boxing = configuration([action(hands)]);
  boxing.selectedVariant.modifierIds = [...boxing.selectedVariant.modifierIds, ...modifiers].sort();
  const flow = { ...variant(false), variantId: "flow-derived", chartId: "flow-normal", mode: "flow", rulesetId: "flow_colliders_v1" };
  return { plan: mixedPlan, flowConfiguration: { packageId: boxing.packageId, selectedVariant: flow, resolvedEvents: [] }, boxingConfiguration: boxing, equipmentConfigIdentities: { flow: flowIdentity, boxing: equipmentIdentity } };
}
function mixedReady(hands, modifiers) {
  const c = createAeroGameplaySessionCoordinator({ sessionId: "combined-mixed-knee", countdownStepMs: 1 });
  c.configureAuthoredModePlan(mixedConfiguration(hands, modifiers));
  c.advance({ timestampMs: 0, clock: clock(0, false), input: input(null) });
  assert.equal(c.requestStart(0).accepted, true);
  for (const t of [1, 2, 3]) c.advance({ timestampMs: t, clock: clock(0, false) });
  return c;
}
function mixedSend(c, song) {
  const sample = evidence(song);
  const equipment = poses(sample).map(p => ({ ...p, mode: "flow", geometryIdentity: "aerobeat/saber_capsule_v1", configIdentity: flowIdentity }));
  return c.advance({ timestampMs: song + 10, clock: clock(song), input: input(sample), equipmentPoses: equipment });
}

function headingPlan(cuts = [50, 1300, 3000, 4000], variant = "ninety") {
  const completeCuts = variant === "full-circle" ? [...cuts, ...Array.from({ length: 8 }, (_, i) => 5000 + i * 1000)] : cuts;
  return { variant, initialState: { clockPosition: 12, headingDegrees: 0 }, transitions: completeCuts.map((cutTimeMs, i) => {
    const position = variant === "full-circle" ? (i + 1) % 12 : variant === "lane-turns" ? [3, 1, 11, 0][i] : [1, 2, 1, 0][i];
    return { id: `${variant}:authored:heading-${i}`, sourceCandidateId: `heading-${i}`, sourceCandidateKind: "authored", cueTimeMs: cutTimeMs - (variant === "lane-turns" ? 10 + i : 0), cutTimeMs, authoredBeat: i + 1, state: { clockPosition: position || 12, headingDegrees: position * 30 } };
  }) };
}

test("Heading rejects the full canonical knee preparation/recovery interval transactionally", () => {
  for (const mixed of [false, true]) for (const variant of ["ninety", "full-circle", "lane-turns"]) {
    const c = createAeroGameplaySessionCoordinator({ sessionId: `heading-knee-safety-${mixed}-${variant}` });
    if (mixed) c.configureAuthoredModePlan(mixedConfiguration());
    else c.configureContent(configuration([action()]));
    c.configureAuthoredHeadingPlan(headingPlan(undefined, variant));
    const before = c.getSnapshot();
    for (const cut of [100, 150, 600, 1000, 1199, 1200]) {
      assert.throws(() => c.configureAuthoredHeadingPlan(headingPlan([cut, 1400, 3000, 4000], variant)), { code: "authored_heading_cut_unsafe" });
      assert.equal(c.getSnapshot(), before);
    }
    c.destroy();
  }
});

for (const variant of ["ninety", "full-circle", "lane-turns"]) test(`${variant} heading-only cut retains future native knee scoring and does not acquire or duplicate progress`, () => {
  const c = createAeroGameplaySessionCoordinator({ sessionId: "heading-native-knee", countdownStepMs: 1 });
  c.configureContent(configuration([action()]));
  c.configureAuthoredHeadingPlan(headingPlan(undefined, variant));
  c.advance({ timestampMs: 0, clock: clock(0, false), input: input(null) });
  assert.equal(c.requestStart(0).accepted, true);
  for (const t of [1, 2, 3]) c.advance({ timestampMs: t, clock: clock(0, false) });
  send(c, 50);
  assert.equal(c.getSnapshot().authoredHeadingPlan.cursor, 1);
  assert.deepEqual(results(c), []);
  hold(c); descend(c);
  assert.deepEqual(results(c), [["planner-stable-drop-left", "hit"]]);
  const earned = JSON.stringify(c.getJudgements());
  send(c, 1300);
  assert.equal(c.getSnapshot().authoredHeadingPlan.cursor, 2);
  assert.equal(JSON.stringify(c.getJudgements()), earned);
  assert.equal(c.getSnapshot().session.calibrationId, "cal");
  assert.equal(c.getScorePartitions().length, 1);
  c.destroy();
});

test("Mixed selects and scores typed knee state with the incoming global chosen hand, then restores Flow", () => {
  for (const hand of ["left", "right"]) {
    const c = mixedReady([hand], [`one_handed_${hand}`]);
    assert.deepEqual(c.getSnapshot().kneeHandSequences, []);
    const before = c.getSnapshot();
    assert.throws(() => mixedSend(c, 50), { code: "equipment_poses_invalid" });
    assert.equal(c.getSnapshot(), before, "outgoing dual Flow equipment cannot commit incoming chosen-hand Boxing");
    send(c, 50, 2, { onlyHand: hand });
    assert.equal(c.getSnapshot().selectedVariant.mode, "boxing");
    assertFutureRow(c, [hand]); // Early presentation, still no preparation/input activation.
    for (const t of [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]) send(c, t, t <= 600 ? 2 : 2 - (t - 600) / 200, { onlyHand: hand });
    assert.deepEqual(results(c), [["planner-stable-drop-left", "hit"]]);
    assert.equal(c.getScorePartitions()[0].equipmentConfigIdentity.value, equipmentIdentity.value);
    assert.equal(c.getScorePartitions()[0].score, 100);
    const returning = c.getSnapshot();
    assert.throws(() => send(c, 1300, 2, { onlyHand: hand }), { code: "equipment_poses_invalid" });
    assert.equal(c.getSnapshot(), returning, "wrong returning roles do not partially commit");
    mixedSend(c, 1300);
    assert.equal(c.getSnapshot().selectedVariant.mode, "flow");
    assert.deepEqual(c.getSnapshot().kneeHandSequences, []);
    assert.deepEqual(results(c), [["planner-stable-drop-left", "hit"]]);
    c.seekTo(500);
    assert.equal(c.getSnapshot().selectedVariant.mode, "boxing");
    assert.equal(c.getJudgements().length, 0);
    assert.equal(c.getSnapshot().kneeHandSequences[0].view.sequencePhase, "cancelled", "existing seek semantics cancel in-flight hold rather than restoring later contact");
    c.seekTo(0); assert.deepEqual(c.getSnapshot().kneeHandSequences, []);
    c.reset(2000); assert.equal(c.getSnapshot().selectedVariant.mode, "flow");
    c.destroy();
  }
});

test("Mixed incoming reserved singleton uses the incoming segment without relaxing dual-hand ordinary equipment", () => {
  const c = mixedReady(["right"]);
  for (const t of [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]) send(c, t, t <= 600 ? 2 : 2 - (t - 600) / 200, { onlyHand: "right" });
  assert.equal(c.getSnapshot().selectedVariant.mode, "boxing");
  assert.deepEqual(results(c), [["planner-stable-drop-left", "hit"]]);
  assert.equal(c.getScorePartitions()[0].equipmentConfigIdentity.value, equipmentIdentity.value);
  const before = c.getSnapshot();
  assert.throws(() => send(c, 1250, 2, { onlyHand: "right" }), { code: "equipment_poses_invalid" });
  assert.equal(c.getSnapshot(), before, "singleton reservation ends at canonical recovery, not at mode cut");
  mixedSend(c, 1300);
  assert.deepEqual(c.getSnapshot().kneeHandSequences, []);
  c.destroy();
});

test("Mixed finalizes entirely skipped typed knees and rejects cuts through canonical phase windows", () => {
  const c = mixedReady();
  mixedSend(c, 1400);
  assert.deepEqual(results(c), [["planner-stable-drop-left", "miss"]]);
  assert.equal(c.getScorePartitions()[0].equipmentConfigIdentity.value, equipmentIdentity.value);
  assert.equal(c.getSnapshot().selectedVariant.mode, "flow");
  assert.deepEqual(c.getSnapshot().kneeHandSequences, []);
  c.reset(2000);
  const before = c.getSnapshot();
  for (const cutTimeMs of [150, 1199, 1200]) {
    const config = mixedConfiguration();
    config.plan = { ...mixedPlan, transitions: cutTimeMs === 150 ? [{ ...mixedPlan.transitions[0], cueTimeMs: cutTimeMs, cutTimeMs }, mixedPlan.transitions[1]] : [mixedPlan.transitions[0], { ...mixedPlan.transitions[1], cueTimeMs: cutTimeMs, cutTimeMs }] };
    assert.throws(() => c.configureAuthoredModePlan(config), { code: "authored_mode_cut_unsafe" });
    assert.equal(c.getSnapshot(), before);
  }
  c.destroy();
});

for (const [mode, rulesetId] of [["flow", "flow_colliders_v1"], ["boxing", "boxing_collider_v1"], ["boxing", "boxing_collider_vr_v1"]]) {
  test(`${mode}/${rulesetId} admits canonical knees and retains native on-time/late scoring exactly once`, () => {
    for (const offset of [0, 10]) {
      const c = createAeroGameplaySessionCoordinator({ sessionId: `native-knee-${rulesetId}-${offset}`, countdownStepMs: 1 });
      const config = configuration([action()]);
      config.selectedVariant = { ...config.selectedVariant, mode, rulesetId };
      c.configureContent(config);
      assert.equal(c.getSnapshot().session.state, "calibrating");
      c.advance({ timestampMs: 0, clock: clock(0, false), input: input(null) });
      assert.equal(c.requestStart(0).accepted, true);
      for (const t of [1, 2, 3]) c.advance({ timestampMs: t, clock: clock(0, false) });
      assert.equal(c.getSnapshot().session.state, "playing");
      const advance = (song, y) => {
        const sample = evidence(song, y);
        const equipment = poses(sample).map(pose => mode === "flow" ? { ...pose, mode: "flow", geometryIdentity: "aerobeat/saber_capsule_v1", configIdentity: flowIdentity } : pose);
        c.advance({ timestampMs: song + 10, clock: clock(song), input: input(sample), equipmentPoses: equipment });
      };
      for (const t of [100, 200, 300, 400, 500]) advance(t, 2);
      assert.equal(c.getSnapshot().kneeHandSequences[0].view.sequencePhase, "wait");
      for (const [t, y] of [[600, 2], [700, 1.5], [800, 1], [900, .5]]) advance(t, y);
      if (offset) advance(1000, .5);
      advance(1000 + offset, 0);
      assert.deepEqual(results(c), [["planner-stable-drop-left", "hit"]]);
      const judgement = c.getJudgements()[0], partition = c.getScorePartitions()[0];
      assert.equal(isGameplayJudgement(judgement), true);
      assert.equal(judgement.rulesetId, rulesetId);
      assert.equal(judgement.timingOffsetMs, offset);
      assert.equal(c.getSnapshot().kneeHandSequences[0].view.contactTimeMs, 1000 + offset);
      assert.equal(judgement.tier, mode === "flow" || offset === 0 ? "great" : "good");
      assert.equal(partition.score, mode === "flow" || offset === 0 ? 100 : 50);
      assert.equal(partition.hits, 1); assert.equal(partition.rulesetId, rulesetId);
      assert.equal(partition.equipmentConfigIdentity.value, (mode === "flow" ? flowIdentity : equipmentIdentity).value);
      assert.deepEqual(partition.modifierIds, ["knee_drop_upper_body_v1"]);
      assert.deepEqual(partition.scoreIdentityHash, hash("c"));
      assert.equal(c.getSnapshot().selectedVariant.mode, mode);
      assert.equal(c.getSnapshot().selectedVariant.rulesetId, rulesetId);
      advance(1020 + offset, 0); advance(1040 + offset, 0);
      assert.equal(c.getJudgements().length, 1); assert.deepEqual(c.getScorePartitions()[0], partition);
      c.destroy();
    }
  });
}

test("crossed collider pairs, retired domains and missing upper-body modifier reject transactionally", () => {
  const c = ready(); hold(c); const before = c.getSnapshot();
  for (const [mode, rulesetId, code] of [
    ["flow", "boxing_collider_v1", "variant_identity_invalid"],
    ["flow", "boxing_collider_vr_v1", "variant_identity_invalid"],
    ["boxing", "flow_colliders_v1", "variant_identity_invalid"],
    ["flow", "flow_grid_v2", "ruleset_invalid"],
    ["boxing", "boxing_collider_knee_v1", "knee_hand_variant_invalid"]
  ]) {
    const config = configuration([action()]);
    config.selectedVariant = { ...config.selectedVariant, mode, rulesetId };
    assert.throws(() => c.configureContent(config), { code });
    assert.equal(c.getSnapshot(), before);
  }
  for (const [mode, rulesetId] of [["flow", "flow_colliders_v1"], ["boxing", "boxing_collider_v1"], ["boxing", "boxing_collider_vr_v1"]]) {
    const config = configuration([action()], false);
    config.selectedVariant = { ...config.selectedVariant, mode, rulesetId };
    assert.throws(() => c.configureContent(config), { code: "knee_hand_variant_invalid" });
    assert.equal(c.getSnapshot(), before);
  }
  c.destroy();
});

test("a grab after the rings arrive scores; one too late for the slam misses; contact lasts through recovery", () => {
  const e = action();
  e.phases = { prepareStartMs: 100, holdStartMs: 2100, descentStartMs: 3100, contactMs: 3700, recoveryEndMs: 4500 };
  e.centerTimestampMs = e.phases.contactMs;
  for (const start of [1900, 2200, 3000]) {
    const inTime = start < 3000;
    const c = ready([e]);
    const view = () => c.getSnapshot().kneeHandSequences[0].view;
    for (let t = start; t < 3100; t += 100) {
      send(c, t, 2, { age: 40 });
      assert.equal(view().contactTimeMs, null);
    }
    assert.equal(view().sequencePhase, inTime ? "wait" : "hold");
    for (let t = 3100; t <= 3700; t += 100) send(c, t, (3700 - t) / 300, { leftX: 1.0625, age: 40 });
    send(c, 3800);
    if (inTime) {
      assert.equal(view().contactTimeMs, 3700);
      assert.deepEqual(view().hands.left.actualPosition, { x: 1.0625, y: 0 });
      assert.equal(view().hands.left.actualProgress, 1);
      assert.equal(c.getScorePartitions()[0].score, 100);
    } else {
      assert.equal(view().contactTimeMs, null);
      assert.equal(view().hands.left.actualPosition, null);
      assert.equal(c.getScorePartitions()[0].misses, 1);
    }
    send(c, 4499); assert.equal(view().contactTimeMs, inTime ? 3700 : null);
    send(c, 4500); assert.deepEqual(c.getSnapshot().kneeHandSequences, []);
    c.destroy();
  }
});

test("two fresh measured hands complete through actual coordinator and score exactly once", () => {
  const c = ready(); hold(c);
  assert.equal(c.getSnapshot().kneeHandSequences[0].view.sequencePhase, "wait");
  descend(c);
  assert.deepEqual(results(c), [["planner-stable-drop-left", "hit"]]);
  const j = c.getJudgements()[0]; assert.equal(isGameplayJudgement(j), true);
  assert.equal(j.evidenceTimestampMs, 1010); assert.equal(j.timingOffsetMs, 0);
  assert.equal(c.getScorePartitions()[0].hits, 1); assert.equal(c.getScorePartitions()[0].score, 100);
  assert.deepEqual(c.getScorePartitions()[0].modifierIds, ["knee_drop_upper_body_v1"]);
  assert.deepEqual(c.getScorePartitions()[0].scoreIdentityHash, hash("c"));
  send(c, 1010, 0); send(c, 1100, 0);
  assert.equal(c.getJudgements().length, 1); assert.equal(c.getScorePartitions()[0].hits, 1);
  assert.equal(c.getSnapshot().kneeHandSequences[0].view.sequencePhase, "recovery");
  send(c, 1200, 0); assert.deepEqual(c.getSnapshot().kneeHandSequences, []);
});

test("singleton chosen right hand still holds and follows complete path; Seated adds no variant", () => {
  const c = ready([action(["right"])]); hold(c); descend(c);
  assert.equal(c.getScorePartitions()[0].hits, 1);
  assert.deepEqual(Object.keys(c.getSnapshot().kneeHandSequences[0].view.hands), ["right"]);
  const noHold = ready([action(["right"])]); send(noHold, 1000, 0); send(noHold, 1051, 0);
  assert.deepEqual(results(noHold), [["planner-stable-drop-left", "miss"]]);
});

test("explicit singleton scores with only chosen measured wrist and pose, without unused-hand evidence", () => {
  for (const hand of ["left", "right"]) {
    const c = ready([action([hand])]);
    for (const t of [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]) {
      const sample = send(c, t, t <= 600 ? 2 : 2 - (t - 600) / 200, { onlyHand: hand });
      assert.equal(sample.anchors.filter(a => a.anchor.endsWith("_wrist")).length, 1);
      assert.equal(poses(sample).length, 1);
      assert.equal(c.getSnapshot().session.state, "playing");
      assert.equal(c.getSnapshot().safety.ready, true);
    }
    assert.deepEqual(results(c), [["planner-stable-drop-left", "hit"]]);
    assert.equal(c.getScorePartitions()[0].hits, 1); assert.equal(c.getScorePartitions()[0].score, 100);
    send(c, 1010, 0, { onlyHand: hand }); assert.equal(c.getJudgements().length, 1);
  }
});

test("global chosen-hand profile scores ordinary events outside reservation and the full explicit knee sequence", () => {
  for (const hand of ["left", "right"]) {
    const ordinary = { ...punch(), type: `straight_${hand}`, spatialTarget: { targetCell: hand === "left" ? 5 : 6, acceptedSubcells: [], sourceCell: -1 } };
    const before = { ...ordinary, eventId: "before-reservation", centerTimestampMs: 50 };
    const c = ready([before, action([hand]), ordinary], true, [`one_handed_${hand}`]);
    for (const t of [40, 50]) send(c, t, 1, { onlyHand: hand });
    assert.deepEqual(results(c), [["before-reservation", "hit"]], "global policy works before any metadata reservation");
    assertFutureRow(c, [hand]);
    for (const t of [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]) {
      const sample = send(c, t, t <= 600 ? 2 : 2 - (t - 600) / 200, { onlyHand: hand });
      assert.deepEqual(sample.anchors.filter(a => a.anchor.endsWith("_wrist")).map(a => a.anchor), [`${hand}_wrist`]);
      assert.deepEqual(poses(sample).map(p => p.role), [`${hand}_wrist`]);
      assert.equal(c.getSnapshot().session.state, "playing");
      assert.equal(c.getSnapshot().safety.ready, true);
    }
    assert.deepEqual(results(c), [["before-reservation", "hit"], ["planner-stable-drop-left", "hit"]]);
    for (const t of [1590, 1600]) send(c, t, 1, { onlyHand: hand });
    assert.deepEqual(results(c), [["before-reservation", "hit"], ["planner-stable-drop-left", "hit"], ["normal-punch", "hit"]]);
    assert.deepEqual(c.getSnapshot().kneeHandSequences, []);
    const partitions = c.getScorePartitions(); assert.equal(partitions.length, 1);
    assert.equal(partitions[0].hits, 3); assert.equal(partitions[0].score, 500, "existing combo multipliers: 100 + 200 + 200");
    assert.deepEqual(partitions[0].modifierIds, ["knee_drop_upper_body_v1", `one_handed_${hand}`]);
    assert.deepEqual(partitions[0].scoreIdentityHash, hash("d"));
    send(c, 1610, 1, { onlyHand: hand }); assert.equal(c.getJudgements().length, 3);
  }
});

test("metadata singleton cannot override an opposite global chosen-hand policy", () => {
  for (const hand of ["left", "right"]) {
    const other = hand === "left" ? "right" : "left";
    const c = ready([action([other])], true, [`one_handed_${hand}`]);
    const before = c.getSnapshot();
    assert.throws(() => send(c, 100, 2, { onlyHand: other }), { code: "equipment_poses_invalid" });
    assert.equal(c.getSnapshot(), before);
  }
});

test("singleton trajectory input cannot score ordinary punch/guard OBB events", () => {
  const p = { ...punch(), centerTimestampMs: 700 };
  const guard = { ...p, eventId: "ordinary-guard", type: "guard", guardTarget: { leftCell: 4, rightCell: 6 } }; delete guard.spatialTarget;
  const c = ready([action(["left"]), p, guard]);
  for (const t of [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]) send(c, t, t <= 600 ? 2 : 2 - (t - 600) / 200, { onlyHand: "left" });
  assert.equal(c.getJudgements().filter(j => j.eventId !== "planner-stable-drop-left" && j.result === "hit").length, 0);
  send(c, 2200, 0);
  assert.deepEqual(new Map(results(c)), new Map([["planner-stable-drop-left", "hit"], ["normal-punch", "miss"], ["ordinary-guard", "miss"]]));
});

test("ordinary, two-hand and outside-reservation equipment gates remain dual-wrist", () => {
  const ordinary = ready([punch()], false);
  assert.throws(() => send(ordinary, 100, 2, { onlyHand: "left" }), { code: "equipment_poses_invalid" });
  const two = ready(); assert.throws(() => send(two, 100, 2, { onlyHand: "left" }), { code: "equipment_poses_invalid" });
  const single = ready([action(["left"])]);
  assert.throws(() => send(single, 50, 2, { onlyHand: "left" }), { code: "equipment_poses_invalid" });
});

test("singleton provided poses retain strict schema, measured anchor and locked config identity", () => {
  const c = ready([action(["right"])]); send(c, 100, 2, { onlyHand: "right" });
  const sample = evidence(200); sample.anchors = sample.anchors.filter(a => a.anchor !== "left_wrist");
  const before = c.getSnapshot();
  for (const change of [p => { p.mode = "flow"; }, p => { p.anchor.x += 1; }, p => { p.role = "left_wrist"; }, p => { p.scale = -1; }, p => { p.configIdentity.value = "d".repeat(64); }]) {
    const equipment = structuredClone(poses(sample)); change(equipment[0]);
    assert.throws(() => c.advance({ timestampMs: 210, clock: clock(200), input: input(sample), equipmentPoses: equipment }));
    assert.equal(c.getSnapshot(), before, "invalid provided singleton pose rejects transactionally");
  }
  const equipment = poses(sample); equipment.push({ ...equipment[0], role: "left_wrist" });
  assert.throws(() => c.advance({ timestampMs: 210, clock: clock(200), input: input(sample), equipmentPoses: equipment }), { code: "equipment_poses_invalid" }, "providing both roles still requires both measured wrists");
});

test("singleton passive absence resets its hold and genuine safety loss still pauses", () => {
  const c = ready([action(["right"])]);
  for (const t of [100, 200, 300, 400, 500]) send(c, t, 2, { onlyHand: "right" });
  c.advance({ timestampMs: 560, clock: clock(550), input: input(null) });
  assert.equal(c.getSnapshot().kneeHandSequences[0].view.sequencePhase, "prepare");
  for (const [t, y] of [[600, 2], [700, 1.5], [800, 1], [900, .5], [1000, 0], [1100, 0]]) send(c, t, y, { onlyHand: "right" });
  assert.deepEqual(results(c), [["planner-stable-drop-left", "miss"]]);
  const loss = ready([action(["right"])]); send(loss, 100, 2, { onlyHand: "right" });
  loss.advance({ timestampMs: 210, clock: clock(200), input: input(null, { loss: true }) });
  assert.equal(loss.getSnapshot().session.state, "paused_tracking");
  assert.equal(loss.getSnapshot().safety.ready, false);
});

test("left/right endpoint DTO and null authoredBeat use same upper-body path", () => {
  const e = action(); e.type = "knee_drop_right"; e.endpointSide = "right"; e.placement.side = "right"; e.authoredBeat = null;
  for (const modifiers of [[], ["mirror"]]) {
    // The producer already resolves mirror; never flip the incoming endpoint again.
    const c = ready([e], true, modifiers);
    assert.equal(c.getSnapshot().kneeHandSequences[0].endpointSide, "right");
    hold(c); descend(c); assert.equal(c.getScorePartitions()[0].hits, 1);
    assert.equal(c.getSnapshot().kneeHandSequences[0].endpointSide, "right");
  }
});

test("repeated render publications cannot reset sustained hold or manufacture progress", () => {
  const c = ready();
  for (const t of [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]) {
    const y = t <= 600 ? 2 : 2 - (t - 600) / 200;
    const sample = send(c, t, y);
    c.advance({ timestampMs: t + 30, clock: clock(t + 20), input: input(sample), equipmentPoses: poses(sample) });
  }
  assert.equal(c.getScorePartitions()[0].hits, 1); assert.equal(c.getJudgements().length, 1);
});

test("delayed measurements subtract evidence age once, preserving authored contact offset", () => {
  const c = ready();
  for (const t of [100, 200, 300, 400, 500]) send(c, t, 2, { age: 40 });
  descend(c, { age: 40 });
  assert.equal(c.getJudgements()[0].timingOffsetMs, 0);
  assert.equal(c.getJudgements()[0].committedTimelinePositionMs, 1040);
});

test("snapshot consumes same helper geometry and clock view, including presentation-only Test", () => {
  const e = action(); const c = ready([e]); hold(c); send(c, 600); send(c, 700, 1.5);
  const row = c.getSnapshot().kneeHandSequences[0];
  const cfg = createKneeHandSequenceConfig({ ...e.kneeHandSequence, hands: e.hands, phases: e.phases });
  assert.deepEqual(row.trails, cfg.trails); assert.equal(row.view.expectedProgress, .25);
  assert.equal(row.view.hands.left.actualProgress, .25); assert.deepEqual(row.view.hands.left.cuePosition, row.view.hands.left.actualPosition);
  assert.ok(Object.isFrozen(row.trails.left[0])); assert.ok(Object.isFrozen(row.view));
  assert.deepEqual(row.view.hands.left.cuePosition, getKneeHandSequenceView(cfg, createKneeHandSequenceState(), 700).hands.left.cuePosition);
  const v = createAeroGameplaySessionCoordinator(); v.configureContent(configuration([e]), { purpose: "visual_test" });
  v.requestStart(0, { schema: "aerobeat/gameplay_session_start", version: 1, purpose: "visual_test" });
  v.advance({ timestampMs: 100, clock: clock(100) });
  assert.equal(v.getSnapshot().kneeHandSequences.length, 1); assert.deepEqual(v.getJudgements(), []);
});

test("early departure, path shortcut, stale repeated or absent hand evidence expire as normal misses", () => {
  for (const kind of ["early", "shortcut", "stale", "absent", "wrong-hand"]) {
    const c = ready(); hold(c);
    if (kind === "early") send(c, 550, 1);
    if (kind === "shortcut") send(c, 600, 0);
    if (kind === "stale") { const sample = send(c, 600); c.advance({ timestampMs: 691, clock: clock(681), input: input(sample), equipmentPoses: poses(sample) }); }
    if (kind === "absent") { send(c, 600); c.advance({ timestampMs: 650, clock: clock(640), input: input(null) }); }
    if (kind === "wrong-hand") send(c, 600, 1.5, { rightX: 3 });
    send(c, 1100, 0);
    assert.deepEqual(results(c), [["planner-stable-drop-left", "miss"]], kind);
    assert.equal(c.getScorePartitions()[0].hits, 0, kind); assert.equal(c.getScorePartitions()[0].misses, 1, kind);
    assert.equal(c.getSnapshot().kneeHandSequences[0].view.contactTimeMs, null, kind);
  }
});

test("pause cancels in-flight sequence, resume cannot restore held progress", () => {
  const c = ready(); hold(c); c.pause(520);
  assert.equal(c.getSnapshot().kneeHandSequences[0].view.sequencePhase, "cancelled");
  assert.equal(c.resume(521).accepted, true);
  for (const wall of [522, 523, 524]) c.advance({ timestampMs: wall, clock: clock(500, false) });
  c.setJoinWarmup(false); // this test is about held progress, not the resume warm-up
  descend(c); send(c, 1100, 0);
  assert.deepEqual(results(c), [["planner-stable-drop-left", "miss"]]);
});

test("tracking loss, source change and recalibration cannot bridge a held sequence", () => {
  for (const kind of ["loss", "source", "calibration"]) {
    const c = ready(); hold(c);
    if (kind === "loss") {
      c.advance({ timestampMs: 610, clock: clock(600), input: input(null, { loss: true }) });
      assert.equal(c.getSnapshot().session.state, "paused_tracking");
      assert.equal(c.getSnapshot().kneeHandSequences[0].view.sequencePhase, "cancelled");
    } else {
      send(c, 600, 2, kind === "source" ? { sourceIdentity: "other" } : { calibrationId: "cal2" });
      descendAfter(c, kind);
      assert.deepEqual(results(c), [["planner-stable-drop-left", "miss"]], kind);
    }
  }
});
function descendAfter(c, kind) { for (const [t, y] of [[700, 1.5], [800, 1], [900, .5], [1000, 0], [1100, 0]]) send(c, t, y, kind === "source" ? { sourceIdentity: "other" } : { calibrationId: "cal2" }); }

test("new run, explicit seek, reconfigure and destroy do not leak helper state or scores", () => {
  const c = ready(); hold(c); descend(c);
  c.seekTo(0); assert.equal(c.getJudgements().length, 0);
  assertFutureRow(c); // Reset native state, still available for its normal approach.
  assert.equal(c.getSnapshot().session.state, "playing");
  // Wall time remains monotonic while a fresh song timeline begins.
  for (const t of [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]) {
    const s = evidence(t, t <= 600 ? 2 : 2 - (t - 600) / 200); s.measurementTimestampMs += 2000; for (const a of s.anchors) a.measurementTimestampMs = s.measurementTimestampMs;
    c.advance({ timestampMs: t + 2010, clock: clock(t), input: input(s), equipmentPoses: poses(s) });
  }
  assert.equal(c.getScorePartitions()[0].hits, 1);
  c.configureContent(configuration([action()]));
  assert.equal(c.getSnapshot().session.timelinePositionMs, 0); assert.equal(c.getJudgements().length, 0);
  c.destroy(); assert.deepEqual(c.getSnapshot().kneeHandSequences, []);
});

test("expired uncompleted drop is a normal miss even when final clock stops at track end", () => {
  const c = ready(); hold(c);
  c.advance({ timestampMs: 1310, clock: { ...clock(1300, false), durationSeconds: 1.3 } });
  assert.equal(c.getSnapshot().session.state, "completed");
  assert.deepEqual(results(c), [["planner-stable-drop-left", "miss"]]);
  assert.equal(c.getScorePartitions()[0].misses, 1);
});

test("explicit new run clears score/state; pause before preparation does not cancel a future event", () => {
  const c = ready(); hold(c); descend(c);
  const started = c.requestStart(1100, { schema: "aerobeat/gameplay_session_start", version: 1, purpose: "play" });
  assert.equal(started.accepted, true); assert.equal(c.getJudgements().length, 0);
  assertFutureRow(c);
  const future = ready(); future.pause(20); assert.equal(future.resume(21).accepted, true);
  for (const t of [22, 23, 24]) future.advance({ timestampMs: t, clock: clock(0, false) });
  hold(future); descend(future); assert.equal(future.getScorePartitions()[0].hits, 1);
});

test("normal punch route and non-knee score partition still work", () => {
  for (const knee of [false, true]) {
    const c = ready([punch()], knee); send(c, 1590, 1); send(c, 1600, 1);
    assert.deepEqual(results(c), [["normal-punch", "hit"]]);
    assert.deepEqual(c.getScorePartitions()[0].modifierIds, knee ? ["knee_drop_upper_body_v1"] : []);
  }
});

for (const hands of [["left", "right"], ["left"], ["right"]]) {
  test(`paused future swaps keep original ${hands.join("+")} geometry and cancellation across Normal/VR`, () => {
    const modifiers = hands.length === 1 ? [`one_handed_${hands[0]}`] : [];
    const c = ready([action(hands)], true, modifiers);
    for (const t of [100, 200, 300, 400, 500]) send(c, t, 2, hands.length === 1 ? { onlyHand: hands[0] } : {});
    c.pause(520);
    const before = c.getSnapshot();
    const originalTrails = before.kneeHandSequences[0].trails;
    assert.equal(before.kneeHandSequences[0].view.sequencePhase, "cancelled");
    for (const rulesetId of ["boxing_collider_v1", "boxing_collider_vr_v1", "boxing_collider_v1"]) {
      const next = { ...variant(), variantId: `next-${rulesetId}`, rulesetId, modifierIds: [...variant().modifierIds, ...modifiers].sort(), scoreIdentityHash: hash("e") };
      const replacement = { ...action(hands), variantId: next.variantId };
      for (const trail of Object.values(replacement.kneeHandSequence.trails)) for (const point of trail) point.x += .5;
      c.applyFutureContent({ packageId: "actual-selected-package", selectedVariant: next, resolvedEvents: [replacement] });
      assert.deepEqual(c.getSnapshot().kneeHandSequences, before.kneeHandSequences);
      assert.equal(c.getSnapshot().kneeHandSequences[0].trails, originalTrails, "never normalize/retarget the retained original event");
      assert.deepEqual(c.getJudgements(), []);
    }
  });
}

test("a scored knee keeps its old judgement and partition through recovery and a mode swap", () => {
  const c = ready(); hold(c); descend(c); send(c, 1100, 0);
  c.pause(1120);
  const before = c.getSnapshot();
  const judgements = c.getJudgements(); const partitions = c.getScorePartitions();
  c.applyFutureContent({ packageId: "actual-selected-package", selectedVariant: { ...variant(), variantId: "next-vr", rulesetId: "boxing_collider_vr_v1", scoreIdentityHash: hash("e") }, resolvedEvents: [] });
  assert.deepEqual(c.getSnapshot().kneeHandSequences, before.kneeHandSequences);
  assert.deepEqual(c.getJudgements(), judgements);
  assert.deepEqual(c.getScorePartitions(), partitions);
});

test("a retained cancelled knee finalizes under its original truth after switching to Flow", () => {
  const c = ready(); hold(c); c.pause(520);
  c.applyFutureContent({ packageId: "actual-selected-package", selectedVariant: { ...variant(false), variantId: "next-flow", mode: "flow", rulesetId: "flow_colliders_v1", scoreIdentityHash: hash("e") }, resolvedEvents: [] });
  assert.equal(c.getSnapshot().kneeHandSequences[0].view.sequencePhase, "cancelled");
  assert.equal(c.resume(521).accepted, true);
  for (const t of [522, 523, 524]) c.advance({ timestampMs: t, clock: clock(500, false) });
  c.setJoinWarmup(false);
  const sample = evidence(1051, 0);
  c.advance({ timestampMs: 1061, clock: clock(1051), input: input(sample), equipmentPoses: poses(sample).map(pose => ({ ...pose, mode: "flow", geometryIdentity: "aerobeat/saber_capsule_v1" })) });
  assert.deepEqual(results(c), [["planner-stable-drop-left", "miss"]], "cancelled progress cannot resurrect after a mode change");
  assert.deepEqual(c.getScorePartitions()[0].scoreIdentityHash, hash("c"));
});

test("live cuts inside either old or incoming full knee reservation refuse transactionally", () => {
  const next = { ...variant(), variantId: "next-chart", chartId: "next-chart" };
  const incoming = { ...action(), variantId: next.variantId, chartId: next.chartId };
  for (const c of [ready(), ready([punch()])]) {
    const before = c.getSnapshot();
    assert.throws(() => c.applyLiveChartSwap({ packageId: "sibling", selectedVariant: next, resolvedEvents: [incoming], switchAtMs: 700, spawnLeadMs: 100 }), error => error.code === "live_chart_swap_events_in_flight");
    assert.equal(c.getSnapshot(), before);
  }
});

test("a safe live cut at recovery end preserves held progress and original score truth", () => {
  const c = ready(); hold(c);
  const before = c.getSnapshot();
  c.applyLiveChartSwap({ packageId: "sibling", selectedVariant: { ...variant(), variantId: "next-chart", chartId: "next-chart", scoreIdentityHash: hash("e") }, resolvedEvents: [], switchAtMs: 1200, spawnLeadMs: 100 });
  assert.deepEqual(c.getSnapshot().kneeHandSequences, before.kneeHandSequences);
  assert.equal(c.getSnapshot().kneeHandSequences[0].trails, before.kneeHandSequences[0].trails);
  descend(c);
  assert.deepEqual(results(c), [["planner-stable-drop-left", "hit"]]);
  assert.deepEqual(c.getScorePartitions()[0].scoreIdentityHash, hash("c"));
});

test("malformed timed DTOs and old measured-leg events reject transactionally", () => {
  const c = ready(); hold(c); const before = c.getSnapshot();
  const malformed = [
    e => { e.type = "knee_left"; e.spatialTarget = { targetCell: 9, acceptedSubcells: [36] }; },
    e => { e.authoredBeat = { type: "knee_drop_left" }; },
    e => { e.endpointSide = "right"; }, e => { e.placement.side = "right"; },
    e => { e.centerTimestampMs++; }, e => { e.phases.descentStartMs = 50; },
    e => { e.kneeHandSequence.hands = ["left"]; }, e => { delete e.kneeHandSequence.pathRadius; },
    e => { e.hands = []; }, e => { e.variantId = "foreign"; }, e => { e.chartId = "foreign"; }, e => { delete e.variantId; }
  ];
  for (const mutate of malformed) {
    const e = action(); mutate(e);
    assert.throws(() => c.configureContent(configuration([e])));
    assert.equal(c.getSnapshot(), before);
  }
  assert.throws(() => c.configureContent(configuration([action()], false)), /modifier/);
  assert.equal(c.getSnapshot(), before);
});
