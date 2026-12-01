// @ts-check
/**
 * Live chart swap (athlete-score plan section 3): a running Flow session swaps to
 * a sibling difficulty chart at a seam. Events before T keep their judgements,
 * events from T on come from the new chart, nothing is lost or duplicated, and
 * score and combo carry over. A switch point inside the spawn lead window is
 * refused. The paused swap path is covered by validate-gameplay-session.js and
 * validate-mode-switch-beats.js and stays unchanged.
 */
import assert from "node:assert/strict";
import { createAeroGameplaySessionCoordinator, defaultFlowColliderSettings, findChartSeam, spliceChartEvents } from "../src/index.js";

const HASH = "a".repeat(64);
const EQUIPMENT_CONFIG_IDENTITY = Object.freeze({ schema: "aerobeat/equipment_config_identity", version: 1, algorithm: "sha256", value: "b".repeat(64) });
const hashIdentity = (/** @type {string} */ c) => ({ schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: c.repeat(64) });
const variant = (/** @type {string} */ id, /** @type {string} */ c) => Object.freeze({ variantId: id, chartId: id, mode: "flow", rulesetId: "flow_colliders_v1", recipeId: null, modifierIds: [], ranked: false, localOnly: true, mapHash: hashIdentity(c), scoreIdentityHash: hashIdentity(c), provenance: { kind: "authored" } });
const easy = variant("chart-flow-easy", "c");
const hard = variant("chart-flow-hard", "d");
const profileIdentity = Object.freeze({ schema: "aerobeat/prototype_tuning_identity", version: 1, profileId: "profile", profileVersion: "1", contentHash: HASH, class: "between_run_ruleset", regenerationRequired: false });
/** @param {typeof easy} owner @param {string} id @param {number} centerTimestampMs */
const note = (owner, id, centerTimestampMs) => Object.freeze({ schema: "aerobeat/resolved_content_event", version: 3, eventId: id, variantId: owner.variantId, chartId: owner.chartId, centerTimestampMs, sourceEventIds: [`src-${id}`], type: "note", hand: "left", placement: 5 });

const anchor = (/** @type {string} */ name, /** @type {number} */ measured, /** @type {number} */ sx, /** @type {number} */ sy) => ({ schema: "aerobeat/body_grid_anchor_snapshot", version: 1, anchor: name, calibrationId: "cal-1", measurementTimestampMs: measured, valid: true, confidence: 1, rawX: 0.5, rawY: 0.5, x: (sx + 0.5) / 4, y: (2.5 - sy) / 3, cell: 5, subcell: 20 });
const evidence = (/** @type {string} */ frameId, /** @type {number} */ measured, /** @type {[number, number]} */ left) => ({ schema: "aerobeat/gameplay_evidence_snapshot", version: 1, calibrationId: "cal-1", measuredSourceFrameId: frameId, measurementTimestampMs: measured, provenance: "measured", activeBoxingActions: [], anchors: [anchor("nose", measured, 3, 2), anchor("left_shoulder", measured, 0, 0), anchor("right_shoulder", measured, 3, 0), anchor("left_elbow", measured, 0, 0), anchor("right_elbow", measured, 3, 0), anchor("left_wrist", measured, ...left), anchor("right_wrist", measured, 3, 1)], entries: [] });
const poses = (/** @type {ReturnType<typeof evidence>} */ sample) => ["left_wrist", "right_wrist"].map((role) => {
  const wrist = /** @type {Record<string, number>} */ (/** @type {unknown} */ (sample.anchors.find((entry) => entry.anchor === role)));
  return { role, mode: "flow", anchor: { x: wrist.x * 4 - 0.5, y: 2.5 - wrist.y * 3, z: 0 }, scale: 1, orientation: { x: 0, y: 0, z: 0, w: 1 }, geometryIdentity: "aerobeat/saber_capsule_v1", configIdentity: EQUIPMENT_CONFIG_IDENTITY };
});
const input = (/** @type {unknown} */ latest) => ({ sourceIdentity: "camera-a", calibration: { calibrationId: "cal-1", readiness: "countdown" }, tracking: { gameplayPaused: false, freshCalibrationRequired: false }, countdownFrozen: false, latestEvidence: latest, straightQualifications: [] });
const clock = (/** @type {number} */ ms, /** @type {boolean} */ playing) => ({ contextTimeSeconds: ms / 1000, positionSeconds: ms / 1000, playing });

/** Left wrist rests at x=3 and sweeps through cell x=1 around each note center. @param {readonly number[]} centers @param {number} t */
function leftWristAt(centers, t) {
  for (const c of centers) if (Math.abs(t - c) <= 120) return /** @type {[number, number]} */ ([3 - 2 * Math.min(1, (t - (c - 120)) / 120), 1]);
  return /** @type {[number, number]} */ ([3, 1]);
}

function startPlaying(/** @type {readonly unknown[]} */ resolvedEvents) {
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: `live-swap-${Math.random()}`, countdownStepMs: 1 });
  coordinator.configureContent({ packageId: "pkg-easy", selectedVariant: easy, resolvedEvents, profileIdentity });
  coordinator.advance({ timestampMs: 0, clock: clock(0, false), input: input(null) });
  assert.equal(coordinator.requestStart(0).accepted, true);
  for (const timestampMs of [1, 2, 3]) coordinator.advance({ timestampMs, clock: clock(0, false) });
  assert.equal(coordinator.getSnapshot().session.state, "playing");
  return coordinator;
}

/** @param {ReturnType<typeof startPlaying>} coordinator @param {number} from @param {number} to @param {readonly number[]} centers */
function play(coordinator, from, to, centers) {
  for (let t = from; t <= to; t += 16) {
    const sample = evidence(`f-${t}`, t, leftWristAt(centers, t));
    coordinator.advance({ timestampMs: t, clock: clock(t, true), input: input(sample), equipmentPoses: poses(sample) });
  }
}
const hasCode = (/** @type {string} */ code) => (/** @type {unknown} */ error) => Boolean(error && typeof error === "object" && "code" in error && error.code === code);

// Easy: a note every second. Hard: a note every half second, offset, plus one ID
// shared with an Easy note before T (Boxing sibling charts share hashed IDs).
const easyEvents = [1000, 2000, 3000, 4000, 5000, 6000].map((t) => note(easy, `easy-${t}`, t));
const hardEvents = [...[3500, 4500, 5000, 5500, 6500].map((t) => note(hard, `hard-${t}`, t)), Object.freeze({ ...note(hard, "easy-1000", 6000), sourceEventIds: ["src-hard-6000"] })];
const LEAD_MS = 1500;

// 1. Refusals.
{
  const idle = createAeroGameplaySessionCoordinator({ sessionId: "live-swap-idle" });
  idle.configureContent({ packageId: "pkg-easy", selectedVariant: easy, resolvedEvents: easyEvents, profileIdentity });
  assert.throws(() => idle.applyLiveChartSwap({ packageId: "pkg-hard", selectedVariant: hard, resolvedEvents: hardEvents, switchAtMs: 4000, spawnLeadMs: LEAD_MS }), hasCode("live_chart_swap_not_running"), "a swap needs a running or paused run");

  const coordinator = startPlaying(easyEvents);
  play(coordinator, 4, 2500, easyEvents.map((e) => e.centerTimestampMs));
  const before = coordinator.getSnapshot();
  assert.throws(() => coordinator.applyLiveChartSwap({ packageId: "pkg-hard", selectedVariant: hard, resolvedEvents: hardEvents, switchAtMs: 3990, spawnLeadMs: LEAD_MS }), hasCode("live_chart_swap_inside_lead_window"), "T inside the spawn lead window is refused");
  const boxingLike = { ...hard, mode: "boxing", rulesetId: "boxing_collider_v1" };
  assert.throws(() => coordinator.applyLiveChartSwap({ packageId: "pkg-hard", selectedVariant: boxingLike, resolvedEvents: [], switchAtMs: 4500, spawnLeadMs: LEAD_MS }), hasCode("live_chart_swap_variant_mismatch"));
  assert.throws(() => coordinator.applyLiveChartSwap({ packageId: "pkg-hard", selectedVariant: { ...hard, modifierIds: ["no_obstacles"], ranked: false, localOnly: true }, resolvedEvents: [], switchAtMs: 4500, spawnLeadMs: LEAD_MS }), hasCode("live_chart_swap_variant_mismatch"));
  assert.throws(() => coordinator.applyLiveChartSwap({ packageId: "pkg-hard", selectedVariant: hard, resolvedEvents: hardEvents, switchAtMs: 4500, spawnLeadMs: LEAD_MS, flowColliderSettings: { ...defaultFlowColliderSettings, colliderScale: 2 } }), hasCode("live_chart_swap_settings_mismatch"), "different collider settings are refused");
  assert.throws(() => coordinator.applyLiveChartSwap({ packageId: "pkg-easy", selectedVariant: easy, resolvedEvents: easyEvents, switchAtMs: 4500, spawnLeadMs: LEAD_MS }), hasCode("live_chart_swap_same_chart"));
  assert.equal(coordinator.getSnapshot(), before, "refusals change nothing");
  coordinator.destroy();
}

// 2. Swap at a seam while playing: no lost or duplicated events, score and combo carry over.
{
  const coordinator = startPlaying(easyEvents);
  play(coordinator, 4, 2500, easyEvents.map((e) => e.centerTimestampMs));
  const beforeSwap = coordinator.getSnapshot();
  assert.deepEqual(beforeSwap.judgedEventIds, ["easy-1000", "easy-2000"]);
  const [partitionBefore] = beforeSwap.scorePartitions;
  assert.equal(partitionBefore.hits, 2);
  assert.equal(partitionBefore.combo, 2);

  // Choose T with the seam rule: earliest half beat (120 BPM) at least one lead ahead.
  const seam = findChartSeam({ oldEvents: easyEvents, newEvents: hardEvents, timing: { bpm: 120 }, boundaryBeat: 8, mode: "flow", notBeforeMs: 2500 + LEAD_MS });
  assert.ok(seam, "a seam exists");
  assert.equal(seam.beat, 8.5, "beat 8 (4000 ms) is inside the lead window; T slides to beat 8.5");
  const expected = spliceChartEvents(easyEvents, hardEvents, seam.switchAtMs);
  coordinator.applyLiveChartSwap({ packageId: "pkg-hard", selectedVariant: hard, resolvedEvents: hardEvents, switchAtMs: seam.switchAtMs, spawnLeadMs: LEAD_MS });
  const afterSwap = coordinator.getSnapshot();
  assert.equal(afterSwap.selectedVariant.variantId, hard.variantId);
  assert.equal(afterSwap.session.state, "playing");
  assert.deepEqual(afterSwap.scorePartitions, beforeSwap.scorePartitions, "score untouched by the swap itself");
  assert.deepEqual(afterSwap.judgements, beforeSwap.judgements, "judgements untouched");
  assert.equal(afterSwap.chartSwaps.length, 1);
  assert.equal(afterSwap.chartSwaps[0].switchAtMs, seam.switchAtMs);

  const allCenters = expected.map((e) => e.centerTimestampMs);
  assert.deepEqual(allCenters, [1000, 2000, 3000, 4000, 4500, 5000, 5500, 6000, 6500]);
  play(coordinator, 2516, 8000, allCenters);
  const done = coordinator.getSnapshot();
  const judgedIds = done.judgements.map((j) => j.eventId);
  assert.deepEqual([...judgedIds].sort(), expected.map((e) => String(e.eventId)).sort(), "every spliced event judged exactly once");
  assert.equal(new Set(judgedIds).size, judgedIds.length, "no event judged twice");
  assert.ok(judgedIds.includes("easy-1000~chart-flow-hard"), "the colliding Hard ID was renamed");
  assert.ok(!judgedIds.includes("hard-3500"), "new-chart event before T never existed");
  assert.ok(!judgedIds.includes("easy-5000") && !judgedIds.includes("easy-6000"), "old-chart events after T never existed");
  assert.deepEqual(done.judgements.map((j) => j.result), Array(9).fill("hit"), "every note hit");
  assert.equal(done.scorePartitions.length, 1, "one score partition for the whole song");
  const [partition] = done.scorePartitions;
  assert.equal(partition.variantId, easy.variantId, "the song keeps the starting chart's partition");
  assert.equal(partition.hits, 9);
  assert.equal(partition.combo, 9, "combo carried across T");
  assert.equal(partition.maxCombo, 9);
  // Judgements keep the chart they came from.
  assert.equal(done.judgements.filter((j) => j.beatCenterTimestampMs >= seam.switchAtMs).length, 5);
  coordinator.destroy();
}

// 3. Spliced input from the content runtime (old events + new chart) is accepted;
//    judged events after T or a second swap back both behave.
{
  const coordinator = startPlaying(easyEvents);
  play(coordinator, 4, 2500, easyEvents.map((e) => e.centerTimestampMs));
  const spliced = spliceChartEvents(easyEvents, hardEvents, 4490);
  coordinator.applyLiveChartSwap({ packageId: "pkg-hard", selectedVariant: hard, resolvedEvents: spliced, switchAtMs: 4490, spawnLeadMs: LEAD_MS });
  assert.equal(coordinator.getSnapshot().selectedVariant.variantId, hard.variantId);
  play(coordinator, 2516, 3100, [3000]);
  // Swap back to Easy later in the song.
  coordinator.applyLiveChartSwap({ packageId: "pkg-easy", selectedVariant: easy, resolvedEvents: easyEvents, switchAtMs: 5990, spawnLeadMs: LEAD_MS });
  const back = coordinator.getSnapshot();
  assert.equal(back.selectedVariant.variantId, easy.variantId);
  assert.equal(back.chartSwaps.length, 2);
  coordinator.pause(3101);
  assert.equal(coordinator.getSnapshot().session.state, "paused_manual");
  coordinator.destroy();
}

console.log("Live chart swap checks passed.");
