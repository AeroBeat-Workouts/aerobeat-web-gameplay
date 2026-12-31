// @ts-check

import assert from "node:assert/strict";
import { markBuiltGameplayInput } from "@aerobeat/web-contracts";
import { createAeroGameplaySessionCoordinator, equipmentPoseAnchorEpsilonWu } from "../src/index.js";

const HASH = "a".repeat(64);
const CONFIG_A = "d".repeat(64);
const CONFIG_B = "e".repeat(64);
const variant = { variantId: "pose", chartId: "chart-pose", mode: "flow", rulesetId: "flow_colliders_v1", recipeId: null, modifierIds: [], ranked: false, localOnly: true, mapHash: { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: HASH }, scoreIdentityHash: { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: HASH }, provenance: { kind: "imported" } };
const event = { schema: "aerobeat/resolved_content_event", version: 3, eventId: "pose-note", variantId: "pose", chartId: "chart-pose", centerTimestampMs: 1000, sourceEventIds: ["source-pose-note"], type: "note", hand: "left", placement: 5 };
const laterEvent = { ...event, eventId: "later-pose-note", centerTimestampMs: 2000, sourceEventIds: ["source-later-pose-note"], hand: "right", placement: 6 };
const config = { packageId: "pose-package", selectedVariant: variant, resolvedEvents: [event, laterEvent], profileIdentity: { schema: "aerobeat/prototype_tuning_identity", version: 1, profileId: "profile", profileVersion: "1", contentHash: HASH, class: "between_run_ruleset", regenerationRequired: false } };
const clock = (ms, playing) => ({ contextTimeSeconds: ms / 1000, positionSeconds: ms / 1000, playing });
const anchor = (name, measured, sx, sy) => ({ schema: "aerobeat/body_grid_anchor_snapshot", version: 1, anchor: name, calibrationId: "cal-1", measurementTimestampMs: measured, valid: true, confidence: 1, rawX: 0.5, rawY: 0.5, x: (sx + 0.5) / 4, y: (2.5 - sy) / 3, cell: 5, subcell: 20 });
const evidence = (frameId, measured, left = [-0.5, 1], right = [3.5, 1]) => ({ schema: "aerobeat/gameplay_evidence_snapshot", version: 1, calibrationId: "cal-1", measuredSourceFrameId: frameId, measurementTimestampMs: measured, provenance: "measured", activeBoxingActions: [], anchors: [anchor("nose", measured, 3, 2), anchor("left_shoulder", measured, 0, 0), anchor("right_shoulder", measured, 3, 0), anchor("left_elbow", measured, 0, 0), anchor("right_elbow", measured, 3, 0), anchor("left_wrist", measured, ...left), anchor("right_wrist", measured, ...right)], entries: [] });
const input = (sample) => ({ sourceIdentity: "camera-a", calibration: { calibrationId: "cal-1", readiness: "countdown" }, tracking: { gameplayPaused: false, freshCalibrationRequired: false }, countdownFrozen: false, latestEvidence: sample, straightQualifications: [] });
const poses = (sample, identity = CONFIG_A) => ["left_wrist", "right_wrist"].map((role) => { const wrist = sample.anchors.find((entry) => entry.anchor === role); return { role, mode: "flow", anchor: { x: wrist.x * 4 - 0.5, y: 2.5 - wrist.y * 3, z: 0 }, scale: 1, orientation: { x: 0, y: 0, z: 0, w: 1 }, geometryIdentity: "aerobeat/saber_capsule_v1", configIdentity: { schema: "aerobeat/equipment_config_identity", version: 1, algorithm: "sha256", value: identity } }; });
function ready(settings) { const coordinator = createAeroGameplaySessionCoordinator({ sessionId: "pose-boundary", countdownStepMs: 1 }); coordinator.configureContent({ ...config, ...(settings ? { flowColliderSettings: settings } : {}) }); coordinator.advance({ timestampMs: 0, clock: clock(0, false), input: { ...input(null), latestEvidence: null } }); assert.equal(coordinator.requestStart(0).accepted, true); coordinator.advance({ timestampMs: 1, clock: clock(0, false) }); coordinator.advance({ timestampMs: 2, clock: clock(0, false) }); coordinator.advance({ timestampMs: 3, clock: clock(0, false) }); return coordinator; }

const absent = { ...input(null), calibration: { calibrationId: "cal-1", readiness: "ready" }, webcamTrackingAbsent: true, webcamEquipmentConfigIdentity: poses(evidence("config", 0))[0].configIdentity };
{
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: "absent-start", countdownStepMs: 1 });
  coordinator.configureContent(config);
  coordinator.advance({ timestampMs: 0, clock: clock(0, false), input: absent });
  assert.equal(coordinator.requestStart(0).accepted, true);
  for (const t of [1, 2, 3]) coordinator.advance({ timestampMs: t, clock: clock(0, false), input: absent });
  assert.throws(() => coordinator.advance({ timestampMs: 4, clock: clock(4, true), input: input(null) }), /equipment/iu);
  for (const t of [4, 1000, 1500, 3500]) coordinator.advance({ timestampMs: t, clock: clock(t, true), input: absent });
  assert.equal(coordinator.getSnapshot().session.timelinePositionMs, 3500);
  assert.deepEqual(coordinator.getJudgements().map(j => [j.result, j.evidenceTimestampMs]), [["miss", null], ["miss", null]]);
  assert.equal(coordinator.getScorePartitions()[0].misses, 2);
}
{
  const coordinator = ready();
  const measured = (t, left, right) => {
    const sample = evidence(`gap-${t}`, t, left, right);
    coordinator.advance({ timestampMs: t, clock: clock(t, true), input: input(sample), equipmentPoses: poses(sample) });
  };
  measured(980, [-0.5, 1], [3.5, 1]);
  coordinator.advance({ timestampMs: 990, clock: clock(990, true), input: absent });
  measured(1000, [2.5, 1], [3.5, 1]); // Never sweep across the missing frame.
  assert.equal(coordinator.getJudgements().length, 0);
  coordinator.advance({ timestampMs: 1500, clock: clock(1500, true), input: absent });
  measured(1950, [2.5, 1], [3.5, 1]);
  measured(2001, [2.5, 1], [2, 1]);
  assert.deepEqual(Object.fromEntries(coordinator.getJudgements().map(j => [j.eventId, j.result])), { "pose-note": "miss", "later-pose-note": "hit" });
}

// Missing, extra, accessor, mode, role, identity, and anchor errors reject before any state mutation.
for (const mutate of [
  () => undefined,
  (sample) => [...poses(sample), poses(sample)[0]],
  (sample) => poses(sample).map((pose, index) => index === 0 ? { ...pose, extra: true } : pose),
  (sample) => [poses(sample)[0], { ...poses(sample)[1], role: "left_wrist" }],
  (sample) => poses(sample).map((pose) => ({ ...pose, mode: "boxing", geometryIdentity: "aerobeat/glove_obb_v1" })),
  (sample) => [poses(sample, CONFIG_A)[0], poses(sample, CONFIG_B)[1]],
  (sample) => poses(sample).map((pose, index) => index === 0 ? { ...pose, anchor: { ...pose.anchor, x: pose.anchor.x + equipmentPoseAnchorEpsilonWu * 2 } } : pose)
]) {
  const coordinator = ready(); const sample = evidence("invalid", 900); const before = coordinator.getSnapshot();
  const candidate = mutate(sample);
  assert.throws(() => coordinator.advance({ timestampMs: 900, clock: clock(900, true), input: input(sample), ...(candidate === undefined ? {} : { equipmentPoses: candidate }) }), /equipment/iu);
  assert.equal(coordinator.getSnapshot(), before, "invalid pose boundary is transactional");
}

{
  const coordinator = ready(); const sample = evidence("accessor", 900); const hostile = poses(sample); let calls = 0;
  Object.defineProperty(hostile[0], "scale", { enumerable: true, get() { calls += 1; return 1; } });
  const before = coordinator.getSnapshot();
  assert.throws(() => coordinator.advance({ timestampMs: 900, clock: clock(900, true), input: input(sample), equipmentPoses: hostile }), /accessors or hidden/u);
  assert.equal(calls, 0); assert.equal(coordinator.getSnapshot(), before);
}

// The VR builder's marked snapshot is used without a copy, judges the same, and is still checked.
{
  const deepFreeze = (value) => { if (value && typeof value === "object") { Object.values(value).forEach(deepFreeze); Object.freeze(value); } return value; };
  const built = (value) => { Object.values(value).forEach(deepFreeze); return markBuiltGameplayInput(value); };
  const play = (wrap) => { const coordinator = ready(); for (const [id, t, left] of [["a", 900, [-0.5, 1]], ["b", 1000, [1, 1]], ["c", 1010, [1, 1]]]) { const sample = evidence(id, t, left); coordinator.advance({ timestampMs: t, clock: clock(t, true), input: wrap(input(sample)), equipmentPoses: poses(sample) }); } return JSON.stringify([coordinator.getSnapshot(), coordinator.getJudgements(), coordinator.getScorePartitions()]); };
  assert.equal(play(built), play((value) => value));
  for (const change of [{ calibration: { calibrationId: "cal-1", readiness: "nonsense" } }, { calibration: { calibrationId: "cal-2", readiness: "countdown" } }, { countdownFrozen: 1 }, { tracking: null }, { latestEvidence: { schema: "wrong" } }, { straightQualifications: 5 }]) {
    const coordinator = ready(), sample = evidence("bad-built", 900), before = coordinator.getSnapshot();
    assert.throws(() => coordinator.advance({ timestampMs: 900, clock: clock(900, true), input: built({ ...input(sample), ...change }), equipmentPoses: poses(sample) }));
    assert.equal(coordinator.getSnapshot(), before, "a rejected built input changes nothing");
  }
}

// Epsilon-inclusive anchors lock identity; later identity changes reject and cannot fork score partitions.
{
  const coordinator = ready(); const baseline = evidence("baseline", 900); const baselinePoses = poses(baseline);
  baselinePoses[0].anchor.x += equipmentPoseAnchorEpsilonWu;
  coordinator.advance({ timestampMs: 900, clock: clock(900, true), input: input(baseline), equipmentPoses: baselinePoses });
  const hit = evidence("hit", 1000, [1, 1], [3.5, 1]); const hitPoses = poses(hit);
  coordinator.advance({ timestampMs: 1000, clock: clock(1000, true), input: input(hit), equipmentPoses: hitPoses });
  const partition = coordinator.getScorePartitions()[0];
  assert.equal(partition.equipmentConfigIdentity.value, CONFIG_A);
  assert.match(partition.partitionId, new RegExp(`equipment-config-sha256:${CONFIG_A}`, "u"));
  assert.equal(Object.isFrozen(partition.equipmentConfigIdentity), true);
  const changed = evidence("changed", 1001, [1, 1], [3.5, 1]); const before = coordinator.getSnapshot();
  assert.throws(() => coordinator.advance({ timestampMs: 1001, clock: clock(1001, true), input: input(changed), equipmentPoses: poses(changed, CONFIG_B) }), /identity is locked/u);
  assert.equal(coordinator.getSnapshot(), before);
  assert.equal(coordinator.getScorePartitions().length, 1);
}

// A split union must still commit/consume each note exactly once.
for (const facing of [false, true]) {
  const { defaultFlowColliderSettings } = await import("../src/flow-collider-collision.js");
  const coordinator = ready({ ...defaultFlowColliderSettings, colliderDepthBackwardAthleteFacing: facing });
  for (const t of [990, 1000, 1010]) {
    const sample = evidence(`union-${facing}-${t}`, t, [1, 1], [3.5, 1]);
    coordinator.advance({ timestampMs: t, clock: clock(t, true), input: input(sample), equipmentPoses: poses(sample) });
  }
  assert.deepEqual(coordinator.getJudgements().map((j) => [j.eventId, j.result]), [["pose-note", "hit"]]);
  assert.equal(coordinator.getScorePartitions()[0].hits, 1, "two intersecting parts do not duplicate a scored hit");
}
// A chart-bound chosen-hand run accepts only its real measured hand, not a
// fabricated inactive wrist. The default two-hand boundary above stays strict.
for (const hand of ["left", "right"]) {
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: `one-${hand}`, countdownStepMs: 1 });
  const chosenVariant = { ...variant, modifierIds: [`one_handed_${hand}`], provenance: { kind: "composite" } };
  coordinator.configureContent({ ...config, selectedVariant: chosenVariant, resolvedEvents: [{ ...event, hand, placement: hand === "left" ? 5 : 6 }] });
  coordinator.advance({ timestampMs: 0, clock: clock(0, false), input: input(null) });
  assert.equal(coordinator.requestStart(0).accepted, true);
  for (const t of [1, 2, 3]) coordinator.advance({ timestampMs: t, clock: clock(0, false) });
  for (const t of [990, 1000, 1010]) {
    const both = evidence(`chosen-${hand}-${t}`, t, [1, 1], [2, 1]);
    const sample = { ...both, anchors: both.anchors.filter((a) => a.anchor !== `${hand === "left" ? "right" : "left"}_wrist`) };
    const chosenPose = poses(both).filter((p) => p.role === `${hand}_wrist`);
    coordinator.advance({ timestampMs: t, clock: clock(t, true), input: input(sample), equipmentPoses: chosenPose });
  }
  assert.equal(coordinator.getJudgements()[0]?.result, "hit", `${hand} wrist alone genuinely scores`);
  const both = evidence(`wrong-${hand}`, 1020);
  const wrongPose = poses(both).filter((p) => p.role !== `${hand}_wrist`);
  assert.throws(() => coordinator.advance({ timestampMs: 1020, clock: clock(1020, true), input: input(both), equipmentPoses: wrongPose }), /selected hand role/iu);
}
// bwbkg: a trusted webcam Flow grip slide lets the saber's hilt end sit along its blade from the wrist
// (the athlete's fist holds the hilt centre). The reconstructed wrist keeps the strict epsilon, and the
// real slid capsule is what scores. Without the option the slid anchor still rejects.
{
  for (const bad of [Number.NaN, Infinity, "0.1", 0.76, -0.76]) assert.throws(() => createAeroGameplaySessionCoordinator({ flowSaberGripSlide: bad }), /grip slide/u);
  const slide = 0.75, up = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }; // local +X -> judge +Y
  const rotate = (q, v) => { const tx = 2 * (q.y * v.z - q.z * v.y), ty = 2 * (q.z * v.x - q.x * v.z), tz = 2 * (q.x * v.y - q.y * v.x); return { x: v.x + q.w * tx + (q.y * tz - q.z * ty), y: v.y + q.w * ty + (q.z * tx - q.x * tz), z: v.z + q.w * tz + (q.x * ty - q.y * tx) }; };
  const slid = (sample, q, s = slide, error = 0) => poses(sample).map((pose) => { const axis = rotate(q, { x: 1, y: 0, z: 0 }); return { ...pose, orientation: q, anchor: { x: pose.anchor.x + s * axis.x + error, y: pose.anchor.y + s * axis.y, z: s * axis.z } }; });
  const slidReady = (s = slide) => { const coordinator = createAeroGameplaySessionCoordinator({ sessionId: "grip-slide", countdownStepMs: 1, flowSaberGripSlide: s }); coordinator.configureContent(config); coordinator.advance({ timestampMs: 0, clock: clock(0, false), input: { ...input(null), latestEvidence: null } }); assert.equal(coordinator.requestStart(0).accepted, true); for (const t of [1, 2, 3]) coordinator.advance({ timestampMs: t, clock: clock(0, false) }); return coordinator; };
  // Any orientation, including out-of-plane tilt: the anchor's along-blade depth is part of the declared slide.
  const tilt = { x: 0.3, y: -0.4, z: 0.5, w: Math.sqrt(1 - 0.5) };
  for (const q of [up, tilt]) {
    const sample = evidence("slid-accept", 900);
    slidReady().advance({ timestampMs: 900, clock: clock(900, true), input: input(sample), equipmentPoses: slid(sample, q) });
    const strict = ready(); const before = strict.getSnapshot();
    assert.throws(() => strict.advance({ timestampMs: 900, clock: clock(900, true), input: input(sample), equipmentPoses: slid(sample, q) }), /measured wrist/u, "without the option a slid anchor still rejects");
    assert.equal(strict.getSnapshot(), before);
    const off = slidReady(); const offBefore = off.getSnapshot();
    assert.throws(() => off.advance({ timestampMs: 900, clock: clock(900, true), input: input(sample), equipmentPoses: slid(sample, q, slide, equipmentPoseAnchorEpsilonWu * 2) }), /measured wrist/u, "the reconstructed wrist keeps the strict epsilon");
    assert.equal(off.getSnapshot(), offBefore);
    assert.throws(() => slidReady().advance({ timestampMs: 900, clock: clock(900, true), input: input(sample), equipmentPoses: slid(sample, q, slide / 2) }), /measured wrist/u, "only the declared slide is accepted");
  }
  // The real slid capsule scores. Left wrist just below the note cell (y .5..1.5): its hilt-end capsule spans
  // y -0.5..0.25 and cannot reach, while the slid one spans 0.25..1.0 and cuts the note.
  const hit = (useSlide) => { const coordinator = slidReady(); for (const t of [990, 1000, 1010]) { const sample = evidence(`slid-hit-${useSlide}-${t}`, t, [1, -0.5], [3.5, 1]); coordinator.advance({ timestampMs: t, clock: clock(t, true), input: input(sample), equipmentPoses: useSlide ? slid(sample, up) : poses(sample).map((pose) => ({ ...pose, orientation: up })) }); } return coordinator.getJudgements().find((j) => j.eventId === "pose-note")?.result; };
  assert.equal(hit(true), "hit", "the slid capsule cuts the note");
  assert.notEqual(hit(false), "hit", "the same wrist without the slide does not reach it");
}
// Runtime No Bombs is Flow-only and never permits ranked/nonlocal identity.
{
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: "hazard-identity" });
  const noBombs = { ...variant, modifierIds: ["no_bombs"], provenance: { kind: "runtime_composite" } };
  coordinator.configureContent({ ...config, selectedVariant: noBombs });
  assert.deepEqual(coordinator.getSnapshot().selectedVariant.modifierIds, ["no_bombs"]);
  for (const [overrides, expected] of [
    [{ ranked: true }, /unranked and local-only/u],
    [{ localOnly: false }, /unranked and local-only/u],
    [{ mode: "boxing", rulesetId: "boxing_collider_v1" }, /only for Flow/u]
  ]) {
    const before = coordinator.getSnapshot();
    assert.throws(() => coordinator.configureContent({ ...config, selectedVariant: { ...noBombs, ...overrides } }), expected);
    assert.equal(coordinator.getSnapshot(), before, "invalid hazard variant cannot mutate configured content");
  }
}
console.log("Equipment pose frame boundary validation passed, including chosen hands and Flow-only hazard identity.");
