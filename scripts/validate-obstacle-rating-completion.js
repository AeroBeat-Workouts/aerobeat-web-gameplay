// @ts-check

import assert from "node:assert/strict";
import { createAeroGameplaySessionCoordinator } from "../src/index.js";
import { newRating, sectionResult, updateRating } from "../src/athlete-rating.js";

// Public measured-input fixtures follow validate-boxing-vignette-contact.js.
// No synthetic obstacle hits. Boxing contact preserves its no-score/combo policy
// and the host's one wall0 rating input. These are source-boundary regressions.
const HASH = "a".repeat(64);
function variant(rulesetId) {
  return { variantId: "variant", chartId: "chart", mode: rulesetId.startsWith("flow") ? "flow" : "boxing", rulesetId, recipeId: null, modifierIds: [], ranked: false, localOnly: true, mapHash: { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: HASH }, scoreIdentityHash: { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: HASH }, provenance: { kind: "imported" } };
}
function wall(type, eventId = "wall") {
  const geometry = type === "squat" ? { x: 0, y: 2, width: 4, height: 1 } : type === "weave_left" ? { x: 3, y: 0, width: 1, height: 3 } : { x: 0, y: 0, width: 1, height: 3 };
  const gridMask = Array.from({ length: geometry.width * geometry.height }, (_, i) => (geometry.y + Math.floor(i / geometry.width)) * 4 + geometry.x + i % geometry.width);
  return { schema: "aerobeat/resolved_content_event", version: 3, eventId, variantId: "variant", chartId: "chart", type, centerTimestampMs: 1000, intervalStartTimestampMs: 1000, intervalEndTimestampMs: 1300, sourceEventIds: [`source-${eventId}`], sourceGeometry: { schema: "aerobeat/obstacle_source_geometry", version: 1, coordinateSpace: "beatsaber_v3_obstacle_rect", kind: "v3_rect", ...geometry }, gameplayGeometry: { schema: "aerobeat/obstacle_gameplay_geometry", version: 1, coordinateSpace: "aerobeat_top_left_grid", ...geometry }, gridMask, blockedCells: [...gridMask], checkpoint: { kind: "instantaneous", freshnessMs: 150, timingWindowMs: 180, noseSafeCells: Array.from({ length: 12 }, (_, i) => i).filter((i) => !gridMask.includes(i)) }, spatialTarget: { targetCell: 5, acceptedSubcells: [], sourceCell: -1 } };
}
function anchor(name, ms, sx, sy) {
  return { schema: "aerobeat/body_grid_anchor_snapshot", version: 1, anchor: name, calibrationId: "cal-1", measurementTimestampMs: ms, valid: true, confidence: 1, rawX: .5, rawY: .5, x: (sx + .5) / 4, y: (2.5 - sy) / 3, cell: 5, subcell: 20 };
}
function evidence(ms, sx, sy) {
  return { schema: "aerobeat/gameplay_evidence_snapshot", version: 1, calibrationId: "cal-1", measuredSourceFrameId: `frame-${ms}`, measurementTimestampMs: ms, provenance: "measured", activeBoxingActions: [], entries: [], anchors: [anchor("nose", ms, sx, sy), anchor("left_shoulder", ms, 0, 0), anchor("right_shoulder", ms, 3, 0), anchor("left_elbow", ms, 0, 0), anchor("right_elbow", ms, 3, 0), anchor("left_wrist", ms, 1, 1), anchor("right_wrist", ms, 3, 1)] };
}
const input = (sample) => ({ sourceIdentity: "camera-a", calibration: { calibrationId: "cal-1", readiness: "countdown" }, tracking: { gameplayPaused: false, freshCalibrationRequired: false }, countdownFrozen: false, latestEvidence: sample, straightQualifications: [] });
const clock = (ms, ended = false, durationMs = 1400) => ({ contextTimeSeconds: ms / 1000, positionSeconds: ms / 1000, durationSeconds: durationMs / 1000, playing: !ended });
function ready(rulesetId, events, obstaclesEnabled = true) {
  const c = createAeroGameplaySessionCoordinator({ sessionId: `${rulesetId}-${events[0].eventId}`, countdownStepMs: 1 });
  c.configureContent({ packageId: "package", selectedVariant: variant(rulesetId), resolvedEvents: events, obstaclesEnabled, profileIdentity: { schema: "aerobeat/prototype_tuning_identity", version: 1, profileId: "profile", profileVersion: "1", contentHash: HASH, class: "between_run_ruleset", regenerationRequired: false } });
  c.advance({ timestampMs: 0, clock: { ...clock(0), playing: false }, input: input(null) });
  assert.equal(c.requestStart(0).accepted, true);
  for (const timestampMs of [1, 2, 3]) c.advance({ timestampMs, clock: { ...clock(0), playing: false } });
  assert.equal(c.getSnapshot().session.state, "playing");
  return c;
}
function send(c, ms, sx = 1.5, sy = 1, ended = false, tracked = true, durationMs = 1400) {
  const sample = evidence(ms, sx, sy);
  if (!tracked) sample.anchors = sample.anchors.filter((a) => a.anchor !== "nose");
  const selected = c.getSnapshot().selectedVariant;
  const mode = selected.mode;
  // Alternate extension and return on the 100 ms samples instead of parking on the note.
  if (mode === "boxing" && ms % 200 < 100) sample.anchors.find(a => a.anchor === "left_wrist").x = .25;
  const equipmentPoses = ["left_wrist", "right_wrist"].map((role) => {
    const wrist = sample.anchors.find((a) => a.anchor === role);
    assert.ok(wrist);
    return { role, mode, anchor: { x: wrist.x * 4 - .5, y: 2.5 - wrist.y * 3, z: 0 }, scale: 1, orientation: { x: 0, y: 0, z: 0, w: 1 }, geometryIdentity: mode === "flow" ? "aerobeat/saber_capsule_v1" : "aerobeat/glove_obb_v1", configIdentity: { schema: "aerobeat/equipment_config_identity", version: 1, algorithm: "sha256", value: "b".repeat(64) } };
  });
  c.advance({ timestampMs: ms, clock: clock(ms, ended, durationMs), input: input(sample), equipmentPoses });
}

function flowWall(eventId = "wall") {
  const source = wall("weave_right", eventId);
  const { sourceGeometry, gameplayGeometry, gridMask } = source;
  return { schema: source.schema, version: 3, eventId, variantId: "variant", chartId: "chart", centerTimestampMs: 1000, intervalStartTimestampMs: 1000, intervalEndTimestampMs: 1300, sourceEventIds: source.sourceEventIds, authoredBeat: { start: 2, end: 2.6, type: "obstacle", sourceGeometry, gameplayGeometry, gridMask } };
}
function note(rulesetId, eventId = "note", ms = 5000) {
  const base = { schema: "aerobeat/resolved_content_event", version: 3, eventId, variantId: "variant", chartId: "chart", centerTimestampMs: ms, sourceEventIds: [`source-${eventId}`] };
  return rulesetId.startsWith("flow") ? { ...base, type: "note", hand: "left", placement: 5 } : { ...base, type: "straight_left", spatialTarget: { targetCell: 5, acceptedSubcells: [], sourceCell: -1 } };
}
function outcomes(c) { return [...c.getObstacleOutcomes(), ...c.getHazardOutcomes()]; }
// Model-boundary feed fixture matching normal host source, not a collector E2E:
// aerobeat-web-assembly-menu-integration/src/athlete-adaptive.js:199–217.
// actual note tiers, Flow hazard contacts, and Boxing obstacle contacts. Boxing
// contact has no gameplay score/combo consequence but DOES carry rating wall0.
// Classic Flow obstacleOutcomes are not collected by that host (existing gap).
function ratingFeed(c) {
  return [...c.getJudgements().map((j) => j.tier ?? j.result), ...c.getHazardOutcomes().filter((o) => o.result === "contact").map((o) => o.kind === "bomb" ? "bomb" : "wall"), ...c.getObstacleOutcomes().filter((o) => o.rulesetId.startsWith("boxing") && o.result === "contact").map(() => "wall")];
}

const failures = [];
let passed = 0;
function check(label, run) {
  try { run(); passed++; console.log(`PASS ${label}`); }
  catch (error) { failures.push(label); console.error(`FAIL ${label}: ${error.message}`); }
}
const boxingRulesets = ["boxing_collider_v1", "boxing_collider_vr_v1", "boxing_collider_knee_v1"];
const flowRulesets = ["flow_colliders_v1"];
// Classic Flow is intentionally retired; protect rejection, not a dead evaluator.
for (const rulesetId of ["flow_grid_v1", "flow_grid_v2"]) check(`${rulesetId} retired rejection`, () => {
  assert.throws(() => ready(rulesetId, [flowWall()]), /unsupported|supported Flow ruleset/u);
});

for (const rulesetId of boxingRulesets) {
  for (const type of ["squat", "weave_left", "weave_right"]) {
    for (const contact of [false, true]) check(`${rulesetId} ${type} ${contact ? "contact" : "dodge"}`, () => {
      const c = ready(rulesetId, [wall(type)]);
      const [sx, sy] = !contact ? [1.5, 1] : type === "squat" ? [1.5, 0] : type === "weave_left" ? [3, 1] : [0, 1];
      for (const ms of [850, 950, 1050, 1150, 1250, 1350]) send(c, ms, sx, sy);
      assert.deepEqual(outcomes(c).map((o) => [o.eventId, o.rulesetId, o.result, o.consequenceApplied]), [["wall", rulesetId, contact ? "contact" : "avoided", false]], "real continuous nose coverage determines exactly one consequence-free outcome");
      assert.equal(c.getHazardOutcomes().length, 0, "no duplicate hazard route");
      assert.deepEqual(c.getJudgements(), [], "Boxing obstacle must not create a note Miss or synthetic hit");
      assert.deepEqual(ratingFeed(c), contact ? ["wall"] : [], "Boxing dodge adds no rating miss; real contact retains one host wall0");
      assert.deepEqual(updateRating(newRating(), sectionResult(ratingFeed(c)), { sessionMinutes: 0 }), newRating());
      assert.equal(c.getSnapshot().session.state, "playing", "resolved obstacles wait for track end");
      for (const ms of [1450, 1550]) send(c, ms, sx, sy);
      assert.equal(outcomes(c).length, 1, "later live ticks must not re-finalize the obstacle");
      send(c, 1650, sx, sy, true);
      assert.equal(c.getSnapshot().session.state, "completed", "obstacle-only chart completes at track end");
      send(c, 1750, sx, sy, true);
      assert.equal(outcomes(c).length, 1, "terminal advances do not duplicate completion");
    });
  }
}
for (const rulesetId of flowRulesets) {
  for (const contact of [false, true]) check(`${rulesetId} ${contact ? "contact" : "dodge"}`, () => {
    const c = ready(rulesetId, [flowWall()]);
    const sx = contact ? 0 : 2;
    for (const ms of [850, 950, 1050, 1150, 1250, 1350]) send(c, ms, sx, 1);
    assert.deepEqual(outcomes(c).map((o) => [o.eventId, o.result, o.consequenceApplied]), [["wall", contact ? "contact" : "avoided", contact]], "Flow retains its actual contact penalty");
    assert.equal(c.getObstacleOutcomes().length, rulesetId === "flow_grid_v2" ? 1 : 0);
    assert.equal(c.getHazardOutcomes().length, rulesetId === "flow_colliders_v1" ? 1 : 0);
    assert.deepEqual(c.getJudgements(), [], "Flow wall is not a note judgement");
    assert.deepEqual(ratingFeed(c), contact && rulesetId === "flow_colliders_v1" ? ["wall"] : [], "host consumes collider wall contacts, not classic obstacle outcomes");
    for (const ms of [1450, 1550]) send(c, ms, sx, 1);
    assert.equal(outcomes(c).length, 1, "later live ticks must not re-finalize the Flow wall");
    for (const ms of [1650, 1750]) send(c, ms, sx, 1, true);
    assert.equal(c.getSnapshot().session.state, "completed", "Flow wall-only chart completes at track end");
    assert.equal(outcomes(c).length, 1, "Flow completion is stable, not repeated hazards");
  });
}
for (const rulesetId of [...boxingRulesets, ...flowRulesets]) {
  const obstacle = () => rulesetId.startsWith("flow") ? flowWall() : wall("weave_right");
  check(`${rulesetId} mixed pending note and real EOF`, () => {
    const c = ready(rulesetId, [obstacle(), note(rulesetId)]);
    for (const ms of [850, 950, 1050, 1150, 1250, 1350, 1450]) send(c, ms, 2, 1, false, true, 7000);
    assert.equal(outcomes(c).length, 1);
    assert.deepEqual(c.getJudgements(), [], "future note has not reached its window");
    assert.equal(c.getSnapshot().session.state, "playing", "wall resolution must not double-count completion and skip a remaining note");
    for (let ms = 1550; ms <= 6550; ms += 100) send(c, ms, 2, 1, false, true, 7000);
    assert.deepEqual(c.getJudgements().map((j) => [j.eventId, j.result]), [["note", "hit"]], "the actual remaining note receives its real measured contact judgement");
    assert.equal(c.getSnapshot().session.state, "playing", "resolved events alone cannot complete before audio EOF");
    assert.deepEqual(ratingFeed(c), [c.getJudgements()[0].tier], "only the real note tier reaches rating");
    assert.equal(new Set([...outcomes(c), ...c.getJudgements()].map((e) => e.eventId)).size, 2);
    send(c, 7000, 2, 1, true, true, 7000);
    assert.equal(c.getSnapshot().session.state, "completed", "real audio EOF completes the mixed chart");
    assert.equal(outcomes(c).length, 1);
    assert.equal(c.getJudgements().length, 1);
  });
  check(`${rulesetId} disabled`, () => {
    const c = ready(rulesetId, [obstacle()], false);
    for (const ms of [950, 1050, 1150, 1250, 1350, 1450]) send(c, ms, 0, 1, ms >= 1400);
    assert.deepEqual(outcomes(c), []);
    assert.deepEqual(c.getJudgements(), []);
    assert.deepEqual(ratingFeed(c), []);
    assert.equal(c.getSnapshot().session.state, "completed");
  });
  check(`${rulesetId} no tracking`, () => {
    const c = ready(rulesetId, [obstacle()]);
    send(c, 1350, 2, 1, false, false);
    assert.deepEqual(outcomes(c).map((o) => [o.result, o.consequenceApplied]), [["unevaluated_tracking", false]]);
    assert.deepEqual(c.getJudgements(), [], "missing nose evidence must not invent a hit or miss");
    assert.deepEqual(ratingFeed(c), []);
    send(c, 1450, 2, 1, true, false);
    assert.equal(c.getSnapshot().session.state, "completed");
  });
}
// Six real note judgements make the rating section countable (not merely the
// below-six-note no-op). Compare identical note drives with/without one wall.
for (const rulesetId of [...boxingRulesets, ...flowRulesets]) {
  for (const contact of [false, true]) check(`${rulesetId} counted rating section ${contact ? "contact" : "dodge"}`, () => {
    const notes = Array.from({ length: 6 }, (_, i) => note(rulesetId, `note-${i}`, 2000 + i * 400));
    const obstacle = rulesetId.startsWith("flow") ? flowWall() : wall("weave_right");
    const control = ready(rulesetId, notes);
    const c = ready(rulesetId, [obstacle, ...notes]);
    for (let ms = 100; ms <= 5500; ms += 50) {
      send(control, ms, 2, 1, false, true, 7000);
      send(c, ms, contact ? 0 : 2, 1, false, true, 7000);
    }
    assert.equal(control.getJudgements().length, 6, "control exposes six actual note judgements");
    assert.ok(control.getJudgements().every((j) => j.result === "hit"), "rating control uses six real measured hits, not invented tiers");
    assert.deepEqual(c.getJudgements(), control.getJudgements(), "obstacle does not change any real note judgement or add a seventh");
    const baseFeed = ratingFeed(control);
    const feed = ratingFeed(c);
    const appliedWall = contact; // Normal host collects both Boxing and Flow collider contact.
    assert.deepEqual(feed, appliedWall ? [...baseFeed, "wall"] : baseFeed);
    const baseline = sectionResult(baseFeed);
    const section = sectionResult(feed);
    assert.ok(baseline && section, "real rating module counts this section");
    assert.equal(section.notes, appliedWall ? 7 : 6, "rating counts one real wall contact, never an additional false note miss");
    const rating = updateRating(newRating(), { ...section, stars: 2 }, { sessionMinutes: 0 });
    assert.equal(section.s, appliedWall ? baseline.s * 6 / 7 : baseline.s, "wall is weight zero only when its actual consequence applies");
    const baselineRating = updateRating(newRating(), { ...baseline, stars: 2 }, { sessionMinutes: 0 });
    if (appliedWall) assert.ok(rating.R < baselineRating.R, "real wall contact lowers rating relative to its clean six-hit control");
    else assert.deepEqual(rating, baselineRating, "clean dodge leaves rating identical to the real six-hit control");
    assert.equal(rating.sections, 1);
  });
}
assert.equal(failures.length, 0, `${failures.length} obstacle regression cases failed: ${failures.join(", ")}`);
console.log(`Obstacle rating/completion validation passed (${passed} cases).`);
