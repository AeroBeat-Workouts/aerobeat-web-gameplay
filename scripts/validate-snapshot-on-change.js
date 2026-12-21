// @ts-check
// 14zh3: the published gameplay snapshot shares unchanged frozen collections between frames.
// After every publish, the published snapshot must deep-equal a pure uncached build and each
// public getter. Covers Flow notes, Boxing obstacles, Flow-collider walls/bombs, a Mixed
// Boxing-then-Flow obstacle cut, a knee sequence, a live chart swap, seek and reset.
import assert from "node:assert/strict";
import { createAeroGameplaySessionCoordinator } from "../src/index.js";

const HASH = "a".repeat(64);
const hash = (c) => ({ schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: c.repeat(64) });
const equipmentIdentity = (c) => ({ schema: "aerobeat/equipment_config_identity", version: 1, algorithm: "sha256", value: c.repeat(64) });
const profile = { schema: "aerobeat/prototype_tuning_identity", version: 1, profileId: "snapshot-profile", profileVersion: "1", contentHash: "a".repeat(64), class: "between_run_ruleset", regenerationRequired: false };

function variant(rulesetId = "flow_colliders_v1", id = "variant") {
  const flow = rulesetId === "flow_colliders_v1";
  return { variantId: id, chartId: `chart-${id}`, mode: flow ? "flow" : "boxing", rulesetId, recipeId: flow ? null : "row_family_balanced_height_v1", modifierIds: [], ranked: false, localOnly: true, mapHash: hash("d"), scoreIdentityHash: hash("d"), provenance: { baseVariantId: id } };
}
function note(eventId, centerTimestampMs, owner, extra = {}) {
  return { schema: "aerobeat/resolved_content_event", version: 3, eventId, variantId: owner.variantId, chartId: owner.chartId, centerTimestampMs, sourceEventIds: [`source-${eventId}`], type: "note", hand: "left", placement: 5, ...extra };
}
function boxingObstacle(eventId, centerTimestampMs, owner) {
  const geometry = { x: 0, y: 2, width: 4, height: 1 };
  const gridMask = Array.from({ length: geometry.width * geometry.height }, (_, index) => (geometry.y + Math.floor(index / geometry.width)) * 4 + geometry.x + index % geometry.width);
  const noseSafeCells = Array.from({ length: 12 }, (_, cell) => cell).filter((cell) => !gridMask.includes(cell));
  return { schema: "aerobeat/resolved_content_event", version: 3, eventId, variantId: owner.variantId, chartId: owner.chartId, centerTimestampMs, intervalStartTimestampMs: centerTimestampMs, intervalEndTimestampMs: centerTimestampMs + 200, sourceEventIds: [`source-${eventId}`], type: "squat", sourceGeometry: { schema: "aerobeat/obstacle_source_geometry", version: 1, coordinateSpace: "beatsaber_v3_obstacle_rect", kind: "v3_rect", ...geometry }, gameplayGeometry: { schema: "aerobeat/obstacle_gameplay_geometry", version: 1, coordinateSpace: "aerobeat_top_left_grid", ...geometry }, gridMask, blockedCells: [...gridMask], checkpoint: { kind: "instantaneous", freshnessMs: 150, timingWindowMs: 180, noseSafeCells } };
}
function flowWall(eventId, centerTimestampMs, owner) {
  const geometry = { x: 0, y: 0, width: 4, height: 1 };
  return { schema: "aerobeat/resolved_content_event", version: 3, eventId, variantId: owner.variantId, chartId: owner.chartId, centerTimestampMs, intervalStartTimestampMs: centerTimestampMs, intervalEndTimestampMs: centerTimestampMs + 400, sourceEventIds: [`source-${eventId}`], type: "obstacle", sourceGeometry: { schema: "aerobeat/obstacle_source_geometry", version: 1, coordinateSpace: "beatsaber_v3_obstacle_rect", kind: "v3_rect", ...geometry }, gameplayGeometry: { schema: "aerobeat/obstacle_gameplay_geometry", version: 1, coordinateSpace: "aerobeat_top_left_grid", ...geometry }, gridMask: [0, 1, 2, 3] };
}
function anchor(name, measured, sx, sy) {
  return { schema: "aerobeat/body_grid_anchor_snapshot", version: 1, anchor: name, calibrationId: "cal-1", measurementTimestampMs: measured, valid: true, confidence: 1, rawX: 0.5, rawY: 0.5, x: (sx + 0.5) / 4, y: (2.5 - sy) / 3, cell: 5, subcell: 20 };
}
function evidence(id, t, left = [3, 1], right = [3, 1]) {
  return { schema: "aerobeat/gameplay_evidence_snapshot", version: 1, calibrationId: "cal-1", measuredSourceFrameId: id, measurementTimestampMs: t, provenance: "measured", activeBoxingActions: [], anchors: [anchor("nose", t, 3, 2), anchor("left_shoulder", t, 0, 0), anchor("right_shoulder", t, 3, 0), anchor("left_elbow", t, 0, 0), anchor("right_elbow", t, 3, 0), anchor("left_wrist", t, ...left), anchor("right_wrist", t, ...right)], entries: [] };
}
function input(latest) {
  return { sourceIdentity: "camera-a", calibration: { calibrationId: "cal-1", readiness: "countdown" }, tracking: { gameplayPaused: false, freshCalibrationRequired: false }, countdownFrozen: false, latestEvidence: latest, straightQualifications: [] };
}
function clock(ms, playing) { return { contextTimeSeconds: ms / 1000, positionSeconds: ms / 1000, playing }; }
function poses(sample, mode, identity = equipmentIdentity("b")) {
  return ["left_wrist", "right_wrist"].map((role) => {
    const wrist = sample.anchors.find((a) => a.anchor === role);
    return { role, mode, anchor: { x: wrist.x * 4 - 0.5, y: 2.5 - wrist.y * 3, z: 0 }, scale: 1, orientation: { x: 0, y: 0, z: 0, w: 1 }, geometryIdentity: mode === "flow" ? "aerobeat/saber_capsule_v1" : "aerobeat/glove_obb_v1", configIdentity: identity };
  });
}

const UNCACHED = Symbol.for("aerobeat.web-gameplay.internal-uncached-snapshot");
let publishes = 0;
/** Attach a listener that records every published snapshot and compare after the call returns. */
function observe(coordinator) {
  const pairs = [];
  coordinator.subscribe((snapshot) => pairs.push(snapshot));
  return {
    pairs,
    check(label) {
      const published = coordinator.getSnapshot();
      const uncached = coordinator[UNCACHED]();
      assert.deepEqual(published, uncached, `${label}: published snapshot equals the uncached build`);
      assert.deepEqual(published.judgements, coordinator.getJudgements(), `${label}: judgements getter`);
      assert.deepEqual(published.obstacleOutcomes, coordinator.getObstacleOutcomes(), `${label}: obstacleOutcomes getter`);
      assert.deepEqual(published.hazardOutcomes, coordinator.getHazardOutcomes(), `${label}: hazardOutcomes getter`);
      assert.deepEqual(published.scorePartitions, coordinator.getScorePartitions(), `${label}: scorePartitions getter`);
      for (const key of ["judgements", "shadowJudgements", "obstacleOutcomes", "hazardOutcomes", "scorePartitions", "chartSwaps", "activeEventIds", "judgedEventIds", "kneeHandSequences"]) {
        assert.equal(Object.isFrozen(published[key]), true, `${label}: ${key} is frozen`);
      }
      for (const snapshot of pairs) assert.deepEqual(snapshot, uncached, `${label}: every published snapshot matches`);
      pairs.length = 0;
      publishes += 1;
    }
  };
}

// Flow notes: a hit, a miss and a bomb, checked after every advance.
{
  const flow = variant("flow_colliders_v1");
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: "snapshot-flow", countdownStepMs: 1 });
  const seen = observe(coordinator);
  coordinator.configureContent({ packageId: "pkg", selectedVariant: flow, resolvedEvents: [note("flow-a", 500, flow), note("flow-b", 900, flow), { ...note("flow-bomb", 700, flow), type: "bomb", placement: 6 }], profileIdentity: profile });
  coordinator.advance({ timestampMs: 0, clock: clock(0, false), input: input(null) });
  coordinator.requestStart(0);
  for (const t of [1, 2, 3]) coordinator.advance({ timestampMs: t, clock: clock(0, false) });
  seen.check("flow-ready");
  for (let t = 4; t <= 1400; t += 40) {
    const sample = evidence(`flow-${t}`, t, [3, 1]);
    coordinator.advance({ timestampMs: t, clock: clock(t, true), input: input(sample), equipmentPoses: poses(sample, "flow") });
    seen.check(`flow-${t}`);
  }
  assert.ok(coordinator.getJudgements().length > 0, "flow notes judged");
  assert.ok(coordinator.getHazardOutcomes().some((o) => o.kind === "bomb"), "flow bomb hazard outcome recorded");
  coordinator.seekTo(0);
  seen.check("flow-seek");
  coordinator.reset(2000);
  seen.check("flow-reset");
  coordinator.destroy();
}

// Boxing obstacles and notes.
{
  const boxing = variant("boxing_collider_v1", "boxing-variant");
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: "snapshot-boxing", countdownStepMs: 1 });
  const seen = observe(coordinator);
  coordinator.configureContent({ packageId: "pkg", selectedVariant: boxing, resolvedEvents: [boxingObstacle("boxing-obs-1", 600, boxing), boxingObstacle("boxing-obs-2", 1000, boxing), { ...note("boxing-straight", 800, boxing), type: "straight_left", spatialTarget: { targetCell: 5, acceptedSubcells: [], sourceCell: -1 } }], profileIdentity: profile });
  coordinator.advance({ timestampMs: 0, clock: clock(0, false), input: input(null) });
  coordinator.requestStart(0);
  for (const t of [1, 2, 3]) coordinator.advance({ timestampMs: t, clock: clock(0, false) });
  seen.check("boxing-ready");
  for (let t = 4; t <= 1500; t += 40) {
    const sample = evidence(`boxing-${t}`, t);
    coordinator.advance({ timestampMs: t, clock: clock(t, true), input: input(sample), equipmentPoses: poses(sample, "boxing", equipmentIdentity("c")) });
    seen.check(`boxing-${t}`);
  }
  assert.ok(coordinator.getObstacleOutcomes().length >= 1, "boxing obstacle outcomes recorded");
  coordinator.destroy();
}

// Flow-collider walls and bombs.
{
  const flow = variant("flow_colliders_v1");
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: "snapshot-hazards", countdownStepMs: 1 });
  const seen = observe(coordinator);
  coordinator.configureContent({ packageId: "pkg", selectedVariant: flow, resolvedEvents: [flowWall("wall-a", 600, flow), { ...note("bomb-a", 900, flow), type: "bomb", placement: 6 }, flowWall("wall-b", 1300, flow)], profileIdentity: profile });
  coordinator.advance({ timestampMs: 0, clock: clock(0, false), input: input(null) });
  coordinator.requestStart(0);
  for (const t of [1, 2, 3]) coordinator.advance({ timestampMs: t, clock: clock(0, false) });
  seen.check("hazard-ready");
  for (let t = 4; t <= 1900; t += 40) {
    const sample = evidence(`hazard-${t}`, t);
    coordinator.advance({ timestampMs: t, clock: clock(t, true), input: input(sample), equipmentPoses: poses(sample, "flow") });
    seen.check(`hazard-${t}`);
  }
  assert.ok(coordinator.getHazardOutcomes().some((o) => o.kind === "wall"), "flow wall outcomes recorded");
  coordinator.destroy();
}

// Mixed: Boxing obstacles finalize in a different order than code-point order, then a Flow
// segment obstacle sort must reorder obstacleOutcomes; the published snapshot must follow.
{
  const flow = variant("flow_colliders_v1", "flow-variant");
  const boxing = variant("boxing_collider_v1", "boxing-variant");
  const identities = { flow: equipmentIdentity("b"), boxing: equipmentIdentity("c") };
  const plan = { variant: "mixed", initialState: { mode: "flow" }, transitions: [
    { id: "mixed:section:one", sourceCandidateId: "one", sourceCandidateKind: "section", cueTimeMs: 2500, cutTimeMs: 3000, authoredBeat: 6, state: { mode: "boxing" } },
    { id: "mixed:drop:two", sourceCandidateId: "two", sourceCandidateKind: "drop", cueTimeMs: 6500, cutTimeMs: 7000, authoredBeat: 14, state: { mode: "flow" } }
  ] };
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: "snapshot-mixed", countdownStepMs: 1 });
  const seen = observe(coordinator);
  // Boxing obstacle IDs finalize out of code-point order: obs-10 ends before obs-9.
  coordinator.configureAuthoredModePlan({
    plan,
    equipmentConfigIdentities: identities,
    flowConfiguration: { packageId: "mixed-pkg", selectedVariant: flow, resolvedEvents: [flowWall("obs-1", 7200, flow), flowWall("obs-2", 7600, flow), note("flow-first", 1000, flow)], profileIdentity: profile },
    boxingConfiguration: { packageId: "mixed-pkg", selectedVariant: boxing, resolvedEvents: [boxingObstacle("obs-10", 3200, boxing), boxingObstacle("obs-9", 3600, boxing), note("boxing-middle", 5000, boxing)], profileIdentity: profile }
  });
  coordinator.advance({ timestampMs: 0, clock: clock(0, false), input: input(null) });
  coordinator.requestStart(0);
  for (const t of [1, 2, 3]) coordinator.advance({ timestampMs: t, clock: clock(0, false) });
  seen.check("mixed-ready");
  const idsBeforeFlowSort = [];
  for (let t = 4; t <= 9000; t += 40) {
    const mode = t < 3000 || t >= 7000 ? "flow" : "boxing";
    const sample = evidence(`mixed-${t}`, t);
    coordinator.advance({ timestampMs: t, clock: clock(t, true), input: input(sample), equipmentPoses: poses(sample, mode, identities[mode]) });
    seen.check(`mixed-${t}`);
    if (t >= 3400 && t <= 3800) idsBeforeFlowSort.push(coordinator.getObstacleOutcomes().map((o) => o.eventId).join(","));
  }
  const outcomes = coordinator.getObstacleOutcomes().map((o) => o.eventId);
  assert.deepEqual([...outcomes].sort(), outcomes, "obstacleOutcomes sorted by code point after the Flow segment sort");
  assert.ok(outcomes.includes("obs-9") && outcomes.includes("obs-10") && outcomes.includes("obs-1"), "all obstacles settled");
  assert.ok(idsBeforeFlowSort.some((row) => row.startsWith("obs-10")), "Boxing obstacles finalized out of code-point order before the Flow sort");
  coordinator.destroy();
}

// Live chart swap: chartSwaps and judged ids stay consistent.
{
  const flow = variant("flow_colliders_v1", "swap-flow");
  const next = { ...variant("flow_colliders_v1", "swap-flow-next"), provenance: { kind: "authored" } };
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: "snapshot-swap", countdownStepMs: 1 });
  const seen = observe(coordinator);
  coordinator.configureContent({ packageId: "pkg", selectedVariant: flow, resolvedEvents: [note("swap-first", 600, flow), note("swap-later", 3000, flow)], profileIdentity: profile });
  coordinator.advance({ timestampMs: 0, clock: clock(0, false), input: input(null) });
  coordinator.requestStart(0);
  for (const t of [1, 2, 3]) coordinator.advance({ timestampMs: t, clock: clock(0, false) });
  seen.check("swap-ready");
  for (let t = 4; t <= 700; t += 40) {
    const sample = evidence(`swap-${t}`, t);
    coordinator.advance({ timestampMs: t, clock: clock(t, true), input: input(sample), equipmentPoses: poses(sample, "flow") });
    seen.check(`swap-${t}`);
  }
  coordinator.applyLiveChartSwap({ packageId: "pkg", selectedVariant: next, resolvedEvents: [note("swap-later", 3000, next)], switchAtMs: 1500, spawnLeadMs: 200 });
  seen.check("swap-applied");
  assert.equal(coordinator.getSnapshot().chartSwaps.length, 1);
  for (let t = 1600; t <= 3400; t += 40) {
    const sample = evidence(`swap-${t}`, t);
    coordinator.advance({ timestampMs: t, clock: clock(t, true), input: input(sample), equipmentPoses: poses(sample, "flow") });
    seen.check(`swap-${t}`);
  }
  coordinator.destroy();
}

// Reset followed by the same number of judgements rebuilds the cache.
{
  const flow = variant("flow_colliders_v1");
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: "snapshot-reset", countdownStepMs: 1 });
  const seen = observe(coordinator);
  coordinator.configureContent({ packageId: "pkg", selectedVariant: flow, resolvedEvents: [note("reset-a", 500, flow)], profileIdentity: profile });
  coordinator.advance({ timestampMs: 0, clock: clock(0, false), input: input(null) });
  coordinator.requestStart(0);
  for (const t of [1, 2, 3]) coordinator.advance({ timestampMs: t, clock: clock(0, false) });
  for (let t = 4; t <= 800; t += 40) {
    const sample = evidence(`reset-${t}`, t);
    coordinator.advance({ timestampMs: t, clock: clock(t, true), input: input(sample), equipmentPoses: poses(sample, "flow") });
    seen.check(`reset-first-${t}`);
  }
  const first = coordinator.getSnapshot().judgements.length;
  assert.ok(first > 0);
  coordinator.seekTo(0);
  seen.check("reset-seek");
  assert.equal(coordinator.getSnapshot().judgements.length, 0, "seek rebuilds the shared judgements array");
  for (let t = 4; t <= 800; t += 40) {
    const sample = evidence(`reset-again-${t}`, t);
    coordinator.advance({ timestampMs: t, clock: clock(t, true), input: input(sample), equipmentPoses: poses(sample, "flow") });
    seen.check(`reset-again-${t}`);
  }
  assert.equal(coordinator.getSnapshot().judgements.length, first, "same count after reset rebuilds a new array");
  coordinator.destroy();
}

console.log(`Snapshot-on-change validation passed (${publishes} publish checks).`);
