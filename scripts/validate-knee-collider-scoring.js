// @ts-check
// The retired measured-leg events must never become upper-body hand drops.
// Positive typed-hand and Mixed scoring checks run in the normal unit chain.
import assert from "node:assert/strict";
import { createAeroGameplaySessionCoordinator, defaultKneeColliderSettings, createKneeColliderSettings, kneeColliderSettingsIdentity } from "../src/index.js";
import { createAeroBodyGridService } from "../../aerobeat-web-input/src/index.js";

const HASH = "a".repeat(64);
const contentHash = { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: HASH };
const variant = (rulesetId = "boxing_collider_knee_v1") => ({ variantId: "knee-chart", chartId: "chart-knee", mode: "boxing", rulesetId, recipeId: null, ranked: false, localOnly: true, modifierIds: [], mapHash: contentHash, scoreIdentityHash: contentHash });
const beat = (type) => ({ schema: "aerobeat/resolved_content_event", version: 3, eventId: `retired-${type}`, variantId: "knee-chart", chartId: "chart-knee", centerTimestampMs: 1000, type, sourceEventIds: ["retired-source"], spatialTarget: { targetCell: 9, acceptedSubcells: [36, 37] }, timingWindowMs: 180, evidenceFreshnessMs: 150 });
const rejectedLeg = (error) => error?.code === "event_type_invalid" && /Legacy measured-leg knee events are unsupported/u.test(error.message);

for (const rulesetId of ["boxing_collider_v1", "boxing_collider_vr_v1", "boxing_collider_knee_v1"]) {
  const game = createAeroGameplaySessionCoordinator();
  game.configureContent({ packageId: "package", selectedVariant: variant(rulesetId), resolvedEvents: [] });
  const before = JSON.stringify(game.getSnapshot());
  for (const type of ["knee_left", "knee_right"]) {
    assert.throws(() => game.configureContent({ packageId: "package", selectedVariant: variant(rulesetId), resolvedEvents: [beat(type)] }), rejectedLeg, `${rulesetId} rejects ${type}, never reinterprets it`);
    assert.equal(JSON.stringify(game.getSnapshot()), before, "rejection is transactional");
    assert.deepEqual(game.getJudgements(), []);
    assert.deepEqual(game.getScorePartitions(), []);
  }
  game.destroy();
}

// Preserve the existing settings validation and identity assertions. A stored
// settings record cannot bring back the retired scoring path.
assert.notEqual(kneeColliderSettingsIdentity(defaultKneeColliderSettings), kneeColliderSettingsIdentity({ ...defaultKneeColliderSettings, colliderScale: 0 }));
assert.equal(kneeColliderSettingsIdentity(defaultKneeColliderSettings), kneeColliderSettingsIdentity({ ...defaultKneeColliderSettings, colliderVisible: true }), "Show has no scoring identity");
for (const key of ["colliderScale", "colliderDepthForward", "colliderDepthBackward"]) {
  assert.notEqual(kneeColliderSettingsIdentity(defaultKneeColliderSettings), kneeColliderSettingsIdentity({ ...defaultKneeColliderSettings, [key]: 2 }), `${key} partitions identity`);
  assert.throws(() => createKneeColliderSettings({ ...defaultKneeColliderSettings, [key]: -1 }), /nonnegative/u);
}
{
  const game = createAeroGameplaySessionCoordinator();
  game.configureContent({ packageId: "package", selectedVariant: variant(), resolvedEvents: [] });
  assert.equal(game.configureKneeColliderSettings({ ...defaultKneeColliderSettings, colliderScale: 2 }).colliderScale, 2);
  assert.throws(() => game.configureContent({ packageId: "package", selectedVariant: variant(), resolvedEvents: [beat("knee_left")], kneeColliderSettings: defaultKneeColliderSettings }), rejectedLeg, "settings cannot restore leg scoring");
  assert.throws(() => game.configureContent({ packageId: "package", selectedVariant: variant("boxing_collider_v1"), resolvedEvents: [], kneeColliderSettings: defaultKneeColliderSettings }), /Knee settings/u);
  game.configureContent({ packageId: "package", selectedVariant: variant("boxing_collider_v1"), resolvedEvents: [] });
  assert.throws(() => game.configureKneeColliderSettings(defaultKneeColliderSettings), /Knee settings/u);
  assert.throws(() => game.configureContent({ packageId: "package", selectedVariant: variant("boxing_spatial_grid_v1"), resolvedEvents: [beat("knee_left")] }), /conversion recipe|unsupported/u);
  game.destroy();
}

// Retain the genuine body-grid boundary: even a calibrated measured leg does
// not make its obsolete event legal. New knee drops are hand-driven only.
{
  const grid = createAeroBodyGridService({ calibrationIdPrefix: "knee-integration" });
  const upper = { nose: [.5, .3], left_shoulder: [.6, .4], right_shoulder: [.4, .4], left_elbow: [.7, .4], right_elbow: [.3, .4], left_wrist: [.8, .4], right_wrist: [.2, .4] };
  const routing = (time, legY = null) => ({ sourceId: "camera-a", timestampMs: time, mirrored: true, landmarks: [...Object.entries(upper).map(([name, [x, y]]) => ({ name, x, y, confidence: .95 })), ...(legY === null ? [] : ["left", "right"].flatMap(side => ["hip", "knee", "ankle"].map(joint => ({ name: `${side}_${joint}`, x: side === "left" ? .65 : .35, y: joint === "hip" ? .55 : joint === "ankle" ? .9 : legY, confidence: .95 }))))] });
  try {
    for (let t = 0; t <= 5500; t += 250) grid.processPoseSample(routing(t));
    const measured = grid.processPoseSample(routing(5600, .5));
    assert.ok(measured.latestEvidence?.kneePose, "actual input still publishes measured telemetry");
    const projectedKnee = measured.latestEvidence.kneePose.legs.find(leg => leg.side === "left").knee;
    const projected = { x: 4 * projectedKnee.x - .5, y: 2.5 - 3 * projectedKnee.y };
    assert.ok(Number.isFinite(projected.x) && Number.isFinite(projected.y));
    assert.ok(Math.abs(projected.x - 1) < .75 && Math.abs(projected.y - .75) < .75);
    const game = createAeroGameplaySessionCoordinator();
    try {
      assert.throws(() => game.configureContent({ packageId: "package", selectedVariant: variant(), resolvedEvents: [beat("knee_left")], kneeColliderSettings: defaultKneeColliderSettings }), rejectedLeg, "genuine measured leg telemetry cannot admit the retired event");
      assert.deepEqual(game.getJudgements(), []);
      assert.deepEqual(game.getScorePartitions(), []);
    } finally { game.destroy(); }
  } finally { grid.destroy(); }
}
console.log("Retired leg-knee rejection, settings and genuine input boundary passed.");
