// @ts-check
// Radio live entry (4cfzk.6.3): ghost preview over still-playing audio, a 3-2-1 timed in song
// time, goLive without seekTo, and a go + 500 ms exclusion boundary. One path serves first join,
// manual-pause resume and tracking recovery. Normal playlists keep the frozen-audio countdown.

import assert from "node:assert/strict";
import { isCountdownSnapshot, isGameplaySessionSnapshot } from "@aerobeat/web-contracts";
import { createAeroGameplaySessionCoordinator } from "../src/index.js";

const HASH = "a".repeat(64);
const SONG_MS = 180_000;

function variant() {
  return { variantId: "variant", chartId: "chart-variant", mode: "boxing", rulesetId: "boxing_semantic_track_v1", recipeId: "row_family_balanced_height_v1", modifierIds: [], ranked: false, mapHash: { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: HASH }, scoreIdentityHash: { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: HASH }, provenance: { baseVariantId: "variant" } };
}
/** @param {string} eventId @param {number} centerTimestampMs */
function hook(eventId, centerTimestampMs) {
  return { schema: "aerobeat/resolved_content_event", version: 3, eventId, variantId: "variant", chartId: "chart-variant", centerTimestampMs, sourceEventIds: [`source-${eventId}`], type: "hook_left" };
}
/** @param {readonly ReturnType<typeof hook>[]} events */
function config(events) {
  return { packageId: "radio-package", selectedVariant: variant(), resolvedEvents: events, profileIdentity: { schema: "aerobeat/prototype_tuning_identity", version: 1, profileId: "profile", profileVersion: "1", contentHash: HASH, class: "between_run_ruleset", regenerationRequired: false } };
}
/** @param {string} name @param {number} cell @param {number} subcell @param {number} measured */
function anchor(name, cell, subcell, measured) {
  return { schema: "aerobeat/body_grid_anchor_snapshot", version: 1, anchor: name, calibrationId: "cal-1", measurementTimestampMs: measured, valid: true, confidence: 1, rawX: 0.5, rawY: 0.5, x: 0.5, y: 0.5, cell, subcell };
}
/** @param {string} frameId @param {number} measured @param {readonly string[]} actions */
function evidence(frameId, measured, actions) {
  const cells = { nose: 1, left_shoulder: 4, right_shoulder: 7, left_elbow: 4, right_elbow: 7, left_wrist: 5, right_wrist: 6 };
  const subs = { nose: 2, left_shoulder: 16, right_shoulder: 23, left_elbow: 16, right_elbow: 23, left_wrist: 20, right_wrist: 27 };
  const anchors = Object.entries(cells).map(([name, cell]) => anchor(name, cell, subs[/** @type {keyof typeof subs} */ (name)], measured));
  return { schema: "aerobeat/gameplay_evidence_snapshot", version: 1, calibrationId: "cal-1", measuredSourceFrameId: frameId, measurementTimestampMs: measured, provenance: "measured", activeBoxingActions: [...actions], anchors, entries: [] };
}
/** @param {ReturnType<typeof evidence> | null} latestEvidence @param {{paused?: boolean, fresh?: boolean}} [options] */
function input(latestEvidence, options = {}) {
  return { calibration: { calibrationId: "cal-1", readiness: "countdown" }, tracking: { gameplayPaused: options.paused === true, freshCalibrationRequired: options.fresh === true }, countdownFrozen: options.paused === true, latestEvidence, straightQualifications: [] };
}
/** @param {number} positionMs @param {boolean} playing */
function clock(positionMs, playing) { return { contextTimeSeconds: positionMs / 1000, positionSeconds: positionMs / 1000, durationSeconds: SONG_MS / 1000, progress: Math.min(1, positionMs / SONG_MS), playing }; }

/** Wall time and song time advance together, like a live station. */
function station(joinMs) {
  const offset = 10_000 - joinMs;
  return { ts: (/** @type {number} */ songMs) => songMs + offset };
}

/** @param {ReturnType<typeof createAeroGameplaySessionCoordinator>} coordinator */
function snap(coordinator) {
  return coordinator.getSnapshot();
}

/** A matching punch frame at song time `songMs`. */
function punch(coordinator, at, songMs, frameId) {
  coordinator.advance({ timestampMs: at.ts(songMs), clock: clock(songMs, true), input: input(evidence(frameId, at.ts(songMs), ["hook_left"])) });
}

/**
 * Tune in at joinMs: ghost preview follows moving audio, then a 3-2-1 in song time to go = join + 3 s.
 * Every frame during preview and countdown carries a matching punch that must never be judged.
 */
function liveJoin(coordinator, events, joinMs) {
  const at = station(joinMs);
  coordinator.configureContent(config(events));
  assert.equal(snap(coordinator).live, undefined, "no live field before live entry is enabled");
  coordinator.setLiveEntry(true);
  coordinator.advance({ timestampMs: at.ts(joinMs), clock: clock(joinMs, true), input: input(evidence(`calib-${joinMs}`, at.ts(joinMs), ["hook_left"])) });
  let s = snap(coordinator);
  assert.equal(s.session.state, "calibrating");
  assert.equal(s.session.timelinePositionMs, joinMs, "calibration ghost preview follows the moving audio clock");
  assert.equal(s.live.preview, true);
  assert.equal(isGameplaySessionSnapshot(s.session), true);
  assert.equal(coordinator.requestStart(at.ts(joinMs)).accepted, true);
  s = snap(coordinator);
  assert.equal(s.session.state, "countdown");
  assert.equal(s.countdown.value, 3);
  assert.equal(s.countdown.gameplayTimeFrozen, false, "live countdown runs over live audio");
  assert.equal(isCountdownSnapshot(s.countdown), true);
  const goMs = joinMs + 3000;
  coordinator.goLive(goMs);
  assert.equal(snap(coordinator).live.goPositionMs, goMs);
  for (const [songMs, value] of [[joinMs + 1, 3], [joinMs + 1000, 2], [joinMs + 1999, 2], [joinMs + 2000, 1], [joinMs + 2999, 1]]) {
    punch(coordinator, at, songMs, `countdown-${songMs}`);
    s = snap(coordinator);
    assert.equal(s.session.state, "countdown", `still counting down at ${songMs}`);
    assert.equal(s.countdown.value, value, `countdown numeral at ${songMs}`);
    assert.equal(s.live.preview, true);
    assert.equal(s.session.timelinePositionMs, songMs, "countdown timeline follows the moving audio clock");
    assert.equal(s.session.pauseReason, null, "live countdown never aborts with countdown_audio_not_frozen");
  }
  assert.equal(coordinator.getJudgements().length, 0, "ghost preview and countdown judge nothing while audio plays");
  coordinator.advance({ timestampMs: at.ts(goMs), clock: clock(goMs, true) });
  s = snap(coordinator);
  assert.equal(s.session.state, "playing", "go enters playing");
  assert.equal(s.session.timelinePositionMs, goMs, "go does not move the timeline");
  assert.equal(s.countdown.state, "complete");
  assert.equal(s.live.preview, false);
  assert.equal(s.live.joinedAtMs, goMs);
  assert.equal(s.live.excludedThroughMs, goMs + 500);
  return { at, goMs };
}

// Join at the start, the middle and the last 20 seconds of a song.
for (const joinMs of [0, 60_000, 160_000]) {
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: `live-join-${joinMs}` });
  const goMs = joinMs + 3000;
  const events = [hook("before-join", Math.max(0, joinMs - 2000)), hook("in-countdown", joinMs + 1500), hook("at-go", goMs), hook("in-grace", goMs + 400), hook("at-boundary", goMs + 500), hook("live-hit", goMs + 1000), hook("live-miss", goMs + 3000)];
  const { at } = liveJoin(coordinator, events, joinMs);
  // Matching punches inside the 500 ms grace never score and never miss.
  punch(coordinator, at, goMs + 400, "grace-400");
  punch(coordinator, at, goMs + 500, "grace-500");
  assert.equal(coordinator.getJudgements().length, 0, "notes due within go + 500 ms are not hits");
  punch(coordinator, at, goMs + 1000, "live-hit-frame");
  coordinator.advance({ timestampMs: at.ts(goMs + 3500), clock: clock(goMs + 3500, true) });
  const judgements = coordinator.getJudgements();
  assert.deepEqual(judgements.map((entry) => [entry.eventId, entry.result]), [["live-hit", "hit"], ["live-miss", "miss"]], "only post-boundary notes are judged; excluded notes never count as misses");
  const partition = coordinator.getScorePartitions()[0];
  assert.equal(partition.hits, 1);
  assert.equal(partition.misses, 1);
  if (joinMs === 160_000) {
    coordinator.advance({ timestampMs: at.ts(SONG_MS), clock: clock(SONG_MS, false) });
    assert.equal(snap(coordinator).session.state, "completed", "a late join still completes at the song end");
    assert.equal(snap(coordinator).live.joinedAtMs, goMs, "the partial run keeps its join time");
  }
}

// Manual pause and tracking loss re-enter through the same live path without resetting the score.
{
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: "live-reentry" });
  const joinMs = 30_000;
  const events = [hook("first-hit", 34_000), hook("during-pause", 40_000), hook("resume-grace", 47_300), hook("second-hit", 49_000), hook("during-loss", 55_000), hook("recovery-grace", 63_400), hook("third-hit", 66_000)];
  const { at, goMs } = liveJoin(coordinator, events, joinMs);
  punch(coordinator, at, 34_000, "first-hit-frame");
  assert.equal(coordinator.getScorePartitions()[0].hits, 1);

  // Manual pause: the station keeps playing; preview follows audio and nothing is judged or missed.
  coordinator.pause(at.ts(36_000));
  for (const songMs of [38_000, 40_000, 42_000]) {
    punch(coordinator, at, songMs, `pause-${songMs}`);
    assert.equal(snap(coordinator).session.state, "paused_manual");
    assert.equal(snap(coordinator).session.timelinePositionMs, songMs, "paused ghost preview follows the moving clock");
    assert.equal(snap(coordinator).live.preview, true);
  }
  assert.equal(coordinator.resume(at.ts(44_000)).accepted, true);
  assert.equal(snap(coordinator).countdown.reason, "manual_resume");
  coordinator.goLive(47_000);
  for (const songMs of [44_000, 45_000, 46_000]) {
    coordinator.advance({ timestampMs: at.ts(songMs), clock: clock(songMs, true) });
    assert.equal(snap(coordinator).session.state, "countdown");
  }
  coordinator.advance({ timestampMs: at.ts(47_000), clock: clock(47_000, true) });
  let s = snap(coordinator);
  assert.equal(s.session.state, "playing");
  assert.equal(s.session.timelinePositionMs, 47_000, "resume go keeps the live timeline");
  assert.equal(s.live.joinedAtMs, goMs, "join time is the first go only");
  assert.equal(s.live.excludedThroughMs, 47_500);
  assert.equal(coordinator.getScorePartitions()[0].hits, 1, "resume does not reset the score");
  punch(coordinator, at, 47_300, "resume-grace-frame");
  punch(coordinator, at, 49_000, "second-hit-frame");

  // Tracking loss: paused_tracking follows the clock, recovery starts an automatic live countdown.
  coordinator.advance({ timestampMs: at.ts(52_000), clock: clock(52_000, true), input: input(null, { paused: true, fresh: true }) });
  assert.equal(snap(coordinator).session.state, "paused_tracking");
  coordinator.advance({ timestampMs: at.ts(55_000), clock: clock(55_000, true), input: input(null, { paused: true, fresh: true }) });
  assert.equal(snap(coordinator).session.timelinePositionMs, 55_000, "tracking-loss ghost preview follows the moving clock");
  assert.equal(snap(coordinator).live.preview, true);
  coordinator.advance({ timestampMs: at.ts(60_000), clock: clock(60_000, true), input: input(null) });
  s = snap(coordinator);
  assert.equal(s.session.state, "countdown");
  assert.equal(s.countdown.reason, "tracking_resume");
  assert.equal(s.session.timelinePositionMs, 60_000);
  // No goLive call: go defaults to three countdown steps after the first counted frame.
  for (const [songMs, value] of [[60_100, 3], [61_100, 2], [62_100, 1]]) {
    coordinator.advance({ timestampMs: at.ts(songMs), clock: clock(songMs, true) });
    assert.equal(snap(coordinator).countdown.value, value);
  }
  coordinator.advance({ timestampMs: at.ts(63_100), clock: clock(63_100, true) });
  s = snap(coordinator);
  assert.equal(s.session.state, "playing");
  assert.equal(s.live.excludedThroughMs, 63_600);
  punch(coordinator, at, 63_400, "recovery-grace-frame");
  punch(coordinator, at, 66_000, "third-hit-frame");
  coordinator.advance({ timestampMs: at.ts(70_000), clock: clock(70_000, true) });
  assert.deepEqual(coordinator.getJudgements().map((entry) => [entry.eventId, entry.result]), [["first-hit", "hit"], ["second-hit", "hit"], ["third-hit", "hit"]], "pause and tracking-loss notes are never judged or missed");
  assert.equal(coordinator.getScorePartitions()[0].hits, 3);
  assert.equal(coordinator.getScorePartitions()[0].misses, 0);
}

// The song can end during live calibration, a manual pause or a tracking pause: the run completes.
for (const held of ["calibrating", "paused_manual", "paused_tracking"]) {
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: `live-end-${held}` });
  const events = [hook("late", SONG_MS - 100)];
  if (held === "calibrating") {
    coordinator.configureContent(config(events));
    coordinator.setLiveEntry(true);
    coordinator.advance({ timestampMs: 10_000, clock: clock(170_000, true), input: input(null) });
  } else {
    const { at } = liveJoin(coordinator, events, 160_000);
    if (held === "paused_manual") coordinator.pause(at.ts(170_000));
    else coordinator.advance({ timestampMs: at.ts(170_000), clock: clock(170_000, true), input: input(null, { paused: true, fresh: true }) });
  }
  assert.equal(snap(coordinator).session.state, held);
  coordinator.advance({ timestampMs: 40_000, clock: clock(SONG_MS, false) });
  assert.equal(snap(coordinator).session.state, "completed", `song end during ${held} completes the run`);
  assert.equal(snap(coordinator).session.pauseReason, null);
  assert.equal(coordinator.getJudgements().length, 0);
}

// A knee hand sequence already preparing at go + 500 ms is excluded, never cancelled and then missed.
{
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: "live-knee" });
  const joinMs = 30_000;
  const goMs = joinMs + 3000;
  const trail = (/** @type {number} */ x) => [{ x, y: 2 }, { x, y: 1 }, { x, y: 0 }];
  /** @param {string} eventId @param {number} prepareStartMs */
  const knee = (eventId, prepareStartMs) => ({
    schema: "aerobeat/resolved_content_event", version: 3, eventId, variantId: "variant", chartId: "chart-variant", type: "knee_drop_left", endpointSide: "left", placement: { kind: "calibrated_upper_reach", side: "left" }, hands: ["left", "right"],
    centerTimestampMs: prepareStartMs + 900, phases: { prepareStartMs, holdStartMs: prepareStartMs + 100, descentStartMs: prepareStartMs + 500, contactMs: prepareStartMs + 900, recoveryEndMs: prepareStartMs + 1100 },
    kneeHandSequence: { trails: { left: trail(1), right: trail(2) }, holdDurationMs: 200, contactToleranceMs: 50, freshnessMs: 80, maxSampleGapMs: 100, minimumConfidence: 0.5, acquisitionRadius: 0.1, pathRadius: 0.1, terminalRadius: 0.1, maxProgressStep: 0.3, backtrackTolerance: 0.05, terminalProgress: 0.95 }
  });
  coordinator.configureContent({ ...config([]), selectedVariant: { ...variant(), rulesetId: "boxing_collider_v1", recipeId: null, modifierIds: ["knee_drop_upper_body_v1"] }, resolvedEvents: [knee("preparing-at-go", goMs + 400), knee("after-boundary", goMs + 3000)] });
  coordinator.setLiveEntry(true);
  const at = station(joinMs);
  coordinator.advance({ timestampMs: at.ts(joinMs), clock: clock(joinMs, true), input: input(evidence("knee-calib", at.ts(joinMs), [])) });
  assert.equal(coordinator.requestStart(at.ts(joinMs)).accepted, true);
  coordinator.goLive(goMs);
  const configIdentity = { schema: "aerobeat/equipment_config_identity", version: 1, algorithm: "sha256", value: HASH };
  const equipmentPoses = ["left_wrist", "right_wrist"].map((role) => ({ role, mode: "boxing", anchor: { x: 4 * 0.5 - 0.5, y: 2.5 - 3 * 0.5, z: 0 }, scale: 1, orientation: { x: 0, y: 0, z: 0, w: 1 }, geometryIdentity: "aerobeat/glove_obb_v1", configIdentity }));
  for (let songMs = goMs; songMs <= goMs + 5000; songMs += 100) coordinator.advance({ timestampMs: at.ts(songMs), clock: clock(songMs, true), input: { ...input(evidence(`knee-${songMs}`, at.ts(songMs), [])), sourceIdentity: "camera" }, equipmentPoses });
  assert.deepEqual(coordinator.getJudgements().map((entry) => [entry.eventId, entry.result]), [["after-boundary", "miss"]], "a sequence preparing inside the exclusion is never a miss");
}

// goLive is only valid during a live countdown; live entry cannot change mid-countdown.
{
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: "live-guards" });
  coordinator.configureContent(config([]));
  assert.throws(() => coordinator.goLive(1000), /live-entry countdown/u);
  assert.throws(() => coordinator.setLiveEntry(/** @type {boolean} */ (/** @type {unknown} */ ("yes"))), /boolean/u);
  coordinator.setLiveEntry(true);
  coordinator.advance({ timestampMs: 0, clock: clock(0, true), input: input(null) });
  coordinator.requestStart(0);
  assert.throws(() => coordinator.setLiveEntry(false), /countdown/u);
  assert.throws(() => coordinator.goLive(-1), /non-negative/u);
  coordinator.reset(10);
  assert.equal(snap(coordinator).live, undefined, "reset disables live entry");
}

// Normal playlists: the frozen-audio countdown still aborts on playing audio and has no live field.
{
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: "normal-countdown" });
  coordinator.configureContent(config([]));
  coordinator.setLiveEntry(false);
  coordinator.advance({ timestampMs: 0, clock: clock(0, false), input: input(null) });
  coordinator.requestStart(0);
  assert.equal(snap(coordinator).countdown.gameplayTimeFrozen, true);
  assert.throws(() => coordinator.goLive(3000), /live-entry countdown/u);
  coordinator.advance({ timestampMs: 10, clock: clock(10, true) });
  assert.equal(snap(coordinator).session.state, "paused_manual");
  assert.equal(snap(coordinator).session.pauseReason, "countdown_audio_not_frozen");
  assert.equal(snap(coordinator).live, undefined);
  // A normal manual pause still holds the timeline while the clock moves.
  coordinator.advance({ timestampMs: 20, clock: clock(500, false) });
  assert.equal(snap(coordinator).session.timelinePositionMs, 0);
}

// Join warm-up: passing notes are neither hits nor misses until the first hit, which ends it for good.
/** @param {string} sessionId @param {readonly ReturnType<typeof hook>[]} events */
function warmupJoin(sessionId, events) {
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId });
  const at = station(30_000);
  coordinator.configureContent(config(events));
  coordinator.setLiveEntry(true);
  coordinator.setJoinWarmup(true);
  coordinator.advance({ timestampMs: at.ts(30_000), clock: clock(30_000, true), input: input(evidence(`${sessionId}-calib`, at.ts(30_000), [])) });
  assert.equal(coordinator.requestStart(at.ts(30_000)).accepted, true);
  assert.throws(() => coordinator.setJoinWarmup(false), /countdown/u);
  coordinator.goLive(33_000);
  coordinator.advance({ timestampMs: at.ts(33_000), clock: clock(33_000, true) });
  assert.equal(snap(coordinator).session.state, "playing");
  assert.equal(snap(coordinator).live.warmup, true);
  assert.equal(snap(coordinator).live.joinedAtMs, null, "a warm-up go is not a join");
  /** @param {number} songMs @param {readonly string[]} [actions] */
  const frame = (songMs, actions = []) => coordinator.advance({ timestampMs: at.ts(songMs), clock: clock(songMs, true), input: input(evidence(`${sessionId}-${songMs}`, at.ts(songMs), actions)) });
  return { coordinator, at, frame };
}
/** @param {ReturnType<typeof createAeroGameplaySessionCoordinator>} coordinator */
const results = (coordinator) => coordinator.getJudgements().map((entry) => [entry.eventId, entry.result]);

{
  const events = [hook("passed-a", 35_000), hook("passed-b", 37_000), hook("first", 40_000), { ...hook("first-pair", 40_000), type: "hook_right" }, hook("later-miss", 43_000)];
  const { coordinator, frame } = warmupJoin("warmup-first-hit", events);
  for (const songMs of [35_000, 36_000, 38_000, 39_000]) frame(songMs);
  assert.deepEqual(results(coordinator), [], "passed notes while armed are never judged");
  assert.equal(coordinator.getScorePartitions().length, 0);
  assert.equal(snap(coordinator).live.warmup, true);
  assert.equal(snap(coordinator).live.joinedAtMs, null);
  frame(40_000, ["hook_left", "hook_right"]);
  assert.equal("warmup" in snap(coordinator).live, false, "the first hit ends the warm-up");
  assert.equal(snap(coordinator).live.joinedAtMs, 40_000);
  assert.equal(coordinator.getScorePartitions()[0].hits, 2);
  assert.equal(coordinator.getScorePartitions()[0].combo, 2);
  assert.equal(snap(coordinator).live.excludedThroughMs, 37_000);
  frame(45_000);
  assert.deepEqual(results(coordinator), [["first", "hit"], ["first-pair", "hit"], ["later-miss", "miss"]], "a simultaneous pair counts; earlier notes are never missed; later misses count");
  assert.equal(coordinator.getScorePartitions()[0].misses, 1);
  assert.equal(coordinator.getScorePartitions()[0].combo, 0);
}

// An earlier unjudged note still inside its late window at the first hit is never missed.
{
  const punchRight = { ...hook("still-open", 39_950), type: "hook_right" };
  const { coordinator, frame } = warmupJoin("warmup-open-earlier", [punchRight, hook("first", 40_000)]);
  frame(40_000, ["hook_left"]);
  frame(45_000);
  assert.deepEqual(results(coordinator), [["first", "hit"]]);
}

// Pause and tracking loss keep an unfinished warm-up; after a hit it never returns.
{
  const { coordinator, at, frame } = warmupJoin("warmup-reentry", [hook("passed", 35_000), hook("first", 75_000), hook("after", 95_000)]);
  coordinator.pause(at.ts(36_000));
  frame(38_000);
  assert.equal(snap(coordinator).live.warmup, true);
  assert.equal(coordinator.resume(at.ts(39_000)).accepted, true);
  coordinator.goLive(42_000);
  frame(42_000);
  assert.equal(snap(coordinator).live.warmup, true);
  assert.equal(snap(coordinator).live.joinedAtMs, null);
  coordinator.advance({ timestampMs: at.ts(50_000), clock: clock(50_000, true), input: input(null, { paused: true, fresh: true }) });
  coordinator.advance({ timestampMs: at.ts(55_000), clock: clock(55_000, true), input: input(null) });
  coordinator.advance({ timestampMs: at.ts(55_100), clock: clock(55_100, true) });
  coordinator.advance({ timestampMs: at.ts(58_100), clock: clock(58_100, true) });
  assert.equal(snap(coordinator).session.state, "playing");
  assert.equal(snap(coordinator).live.warmup, true);
  frame(75_000, ["hook_left"]);
  assert.equal(snap(coordinator).live.warmup, undefined);
  coordinator.pause(at.ts(76_000));
  assert.equal(coordinator.resume(at.ts(77_000)).accepted, true);
  coordinator.goLive(80_000);
  frame(80_000);
  assert.equal(snap(coordinator).warmup.armed, true, "a resume after the first hit warms up again");
  assert.equal(snap(coordinator).live.warmup, undefined, "but it is not a new join");
  assert.equal(snap(coordinator).live.joinedAtMs, 75_000);
  frame(96_000);
  assert.deepEqual(results(coordinator), [["first", "hit"]], "a note passed during a live resume warm-up is not a miss");
  assert.equal(snap(coordinator).live.joinedAtMs, 75_000, "a resume warm-up never moves the join time");
}

// A never-hit song completes with no judgements; reset and setLiveEntry(false) clear the warm-up.
{
  const { coordinator, at, frame } = warmupJoin("warmup-never-hit", [hook("a", 50_000), hook("b", SONG_MS - 100)]);
  frame(60_000);
  coordinator.advance({ timestampMs: at.ts(SONG_MS), clock: clock(SONG_MS, false) });
  assert.equal(snap(coordinator).session.state, "completed");
  assert.deepEqual(results(coordinator), []);
  coordinator.setLiveEntry(false);
  assert.equal(snap(coordinator).live, undefined);
  coordinator.setLiveEntry(true);
  coordinator.setJoinWarmup(true);
  coordinator.reset(at.ts(SONG_MS));
  coordinator.setLiveEntry(true);
  assert.equal(snap(coordinator).live.warmup, undefined);
  assert.throws(() => coordinator.setJoinWarmup(/** @type {boolean} */ (/** @type {unknown} */ (1))), /boolean/u);
}

// Flow colliders: bombs and walls do not exist during the warm-up, and a near miss does not end it.
// The unarmed control runs the same inputs and DOES make contact, so the armed checks cannot pass for nothing.
for (const armed of [false, true]) {
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: `warmup-hazards-${armed}` });
  const at = station(30_000);
  const flowVariant = { ...variant(), mode: "flow", rulesetId: "flow_colliders_v1", recipeId: null, localOnly: true };
  /** @param {string} eventId @param {number} centerTimestampMs @param {string} type @param {object} [extra] */
  const beat = (eventId, centerTimestampMs, type, extra = {}) => ({ schema: "aerobeat/resolved_content_event", version: 3, eventId, variantId: "variant", chartId: "chart-variant", centerTimestampMs, sourceEventIds: [`source-${eventId}`], type, ...extra });
  const wall = (/** @type {string} */ eventId, /** @type {number} */ start) => beat(eventId, start, "obstacle", { intervalStartTimestampMs: start, intervalEndTimestampMs: start + 400, sourceGeometry: { schema: "aerobeat/obstacle_source_geometry", version: 1, coordinateSpace: "beatsaber_v3_obstacle_rect", kind: "v3_rect", x: 1, y: 0, width: 1, height: 3 }, gameplayGeometry: { schema: "aerobeat/obstacle_gameplay_geometry", version: 1, coordinateSpace: "aerobeat_top_left_grid", x: 1, y: 0, width: 1, height: 3 }, gridMask: [1, 5, 9] });
  const note = (/** @type {string} */ eventId, /** @type {number} */ centre) => beat(eventId, centre, "note", { hand: "left", placement: 5 });
  coordinator.configureContent({ ...config([]), selectedVariant: flowVariant, resolvedEvents: [beat("bomb", 35_000, "bomb", { placement: 5 }), wall("wall", 36_000), beat("arc", 37_000, "arc", { hand: "left", intervalStartTimestampMs: 37_000, intervalEndTimestampMs: 37_200, startPlacement: 5, endPlacement: 6 }), note("near", 38_000), note("first", 40_000), wall("inside-grace", 40_400), wall("after-wall", 42_000)] });
  coordinator.setLiveEntry(true);
  coordinator.setJoinWarmup(armed);
  const configIdentity = { schema: "aerobeat/equipment_config_identity", version: 1, algorithm: "sha256", value: HASH };
  /** @param {number} songMs @param {readonly [number, number]} left @param {readonly [number, number]} nose */
  const frame = (songMs, left, nose) => {
    const sample = evidence(`hazard-${songMs}`, at.ts(songMs), []);
    for (const [name, [sx, sy]] of /** @type {const} */ ([["left_wrist", left], ["right_wrist", [3.4, 1]], ["nose", nose]])) Object.assign(/** @type {object} */ (sample.anchors.find((entry) => entry.anchor === name)), { x: (sx + 0.5) / 4, y: (2.5 - sy) / 3 });
    const equipmentPoses = ["left_wrist", "right_wrist"].map((role) => { const wrist = /** @type {ReturnType<typeof anchor>} */ (sample.anchors.find((entry) => entry.anchor === role)); return { role, mode: "flow", anchor: { x: wrist.x * 4 - 0.5, y: 2.5 - wrist.y * 3, z: 0 }, scale: 1, orientation: { x: 0, y: 0, z: 0, w: 1 }, geometryIdentity: "aerobeat/saber_capsule_v1", configIdentity }; });
    coordinator.advance({ timestampMs: at.ts(songMs), clock: clock(songMs, true), input: { ...input(sample), sourceIdentity: "camera" }, equipmentPoses });
    return snap(coordinator);
  };
  frame(30_000, [-0.4, 1], [3, 2]);
  assert.equal(coordinator.requestStart(at.ts(30_000)).accepted, true);
  coordinator.goLive(33_000);
  frame(33_000, [-0.4, 1], [3, 2]);
  // The wrist sits on the bomb and the head inside the wall column.
  let contacted = false;
  for (let songMs = 34_700; songMs <= 36_700; songMs += 100) {
    const s = frame(songMs, songMs <= 35_300 ? [1, 1] : [-0.4, 1], [1, 2]);
    contacted ||= s.hazardContact.active;
    if (armed) { assert.equal(s.hazardContact.active, false, `no hazard contact at ${songMs}`); assert.equal(s.hazardContact.sinceMs, null); }
  }
  if (!armed) {
    assert.equal(contacted, true, "control: the wall is touched");
    for (let songMs = 36_800; songMs <= 37_300; songMs += 100) frame(songMs, [-0.4, 1], [3, 2]);
    assert.deepEqual(results(coordinator).filter(([eventId]) => eventId === "arc"), [["arc", "ignored"]], "control: a passing arc is recorded as ignored");
    assert.deepEqual(coordinator.getHazardOutcomes().map((entry) => [entry.kind, entry.result]), [["bomb", "contact"], ["wall", "contact"]], "control: bomb and wall contact");
    assert.equal(coordinator.getScorePartitions()[0].bombContacts, 1);
    assert.equal(coordinator.getScorePartitions()[0].obstacleContacts, 1);
    continue;
  }
  assert.deepEqual(coordinator.getHazardOutcomes(), []);
  assert.deepEqual(snap(coordinator).obstacleOutcomes, []);
  assert.equal(coordinator.getScorePartitions().length, 0);
  // Pass close to a note without cutting it, then let it expire.
  for (let songMs = 37_700; songMs <= 39_200; songMs += 100) frame(songMs, [2.45, 1], [3, 2]);
  assert.deepEqual(results(coordinator), [], "near_timing does not judge or end the warm-up");
  assert.equal(snap(coordinator).live.warmup, true);
  for (let songMs = 39_800; songMs <= 40_200; songMs += 100) frame(songMs, [songMs < 40_000 ? -0.4 : 1, 1], [3, 2]);
  assert.deepEqual(results(coordinator), [["first", "hit"]]);
  assert.equal(snap(coordinator).live.warmup, undefined);
  assert.equal(coordinator.getScorePartitions()[0].combo, 1);
  assert.equal(coordinator.getScorePartitions()[0].bombContacts, 0);
  assert.equal(snap(coordinator).live.hazardExcludedThroughMs, 40_500, "first hit position plus 500 ms");
  for (let songMs = 40_300; songMs <= 40_900; songMs += 100) assert.equal(frame(songMs, [-0.4, 1], [1, 2]).hazardContact.active, false, `a wall starting inside the grace stays uncollidable at ${songMs}`);
  for (let songMs = 41_900; songMs <= 42_500; songMs += 100) frame(songMs, [-0.4, 1], [1, 2]);
  assert.equal(coordinator.getScorePartitions()[0].obstacleContacts, 1, "hazards after the grace collide");
  coordinator.reset(at.ts(43_000));
  coordinator.setLiveEntry(true);
  assert.equal("hazardExcludedThroughMs" in snap(coordinator).live, false);
}

// Regular play: every resume counts down and warms up until the next hit; the first start does not.
// The unarmed control disarms after go and must miss and collide, so the armed checks cannot pass for nothing.
for (const mode of ["flow", "boxing"]) for (const how of ["pause", "tracking", "recalibration"]) for (const armed of [false, true]) {
  const label = `resume-${mode}-${how}-${armed}`;
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: label });
  const flow = mode === "flow";
  const selected = flow ? { ...variant(), mode: "flow", rulesetId: "flow_colliders_v1", recipeId: null, localOnly: true } : variant();
  /** @param {string} eventId @param {number} centre @param {string} type @param {object} [extra] */
  const beat = (eventId, centre, type, extra = {}) => ({ schema: "aerobeat/resolved_content_event", version: 3, eventId, variantId: "variant", chartId: "chart-variant", centerTimestampMs: centre, sourceEventIds: [`source-${eventId}`], type, ...extra });
  const note = (/** @type {string} */ eventId, /** @type {number} */ centre) => flow ? beat(eventId, centre, "note", { hand: "left", placement: 5 }) : hook(eventId, centre);
  const hazards = flow ? [beat("bomb", 42_000, "bomb", { placement: 5 })] : [];
  coordinator.configureContent({ ...config([]), selectedVariant: selected, resolvedEvents: [note("opening", 5_000), note("passed", 39_000), ...hazards, note("first", 45_000), note("later", 50_000)] });
  let wall = 0;
  /** @param {number} songMs @param {object} [extra] */
  const advance = (songMs, playing = true, extra = {}) => coordinator.advance({ timestampMs: (wall += 100), clock: clock(songMs, playing), ...extra });
  /** @param {string} id @param {boolean} [hit] @param {readonly [number, number]} [left] */
  const sample = (id, hit = false, left = [-0.4, 1]) => {
    const value = evidence(`${label}-${id}`, wall + 100, !flow && hit ? ["hook_left"] : []);
    for (const [name, [sx, sy]] of /** @type {const} */ ([["left_wrist", left], ["right_wrist", [3.4, 1]], ["nose", [3, 2]]])) Object.assign(/** @type {object} */ (value.anchors.find((entry) => entry.anchor === name)), { x: (sx + 0.5) / 4, y: (2.5 - sy) / 3 });
    const configIdentity = { schema: "aerobeat/equipment_config_identity", version: 1, algorithm: "sha256", value: HASH };
    const equipmentPoses = !flow ? [] : ["left_wrist", "right_wrist"].map((role) => { const wrist = /** @type {ReturnType<typeof anchor>} */ (value.anchors.find((entry) => entry.anchor === role)); return { role, mode: "flow", anchor: { x: wrist.x * 4 - 0.5, y: 2.5 - wrist.y * 3, z: 0 }, scale: 1, orientation: { x: 0, y: 0, z: 0, w: 1 }, geometryIdentity: "aerobeat/saber_capsule_v1", configIdentity }; });
    return { input: { ...input(value), sourceIdentity: "camera" }, ...(flow ? { equipmentPoses } : {}) };
  };
  const count = (/** @type {number} */ songMs) => { while (snap(coordinator).session.state === "countdown") advance(songMs, false); };
  advance(0, false, sample("ready"));
  assert.equal(coordinator.requestStart((wall += 100)).accepted, true);
  assert.equal("warmup" in snap(coordinator), false, "the first start does not warm up");
  count(0);
  assert.equal(snap(coordinator).session.state, "playing");
  advance(6_000, true, flow ? sample("at-6_000") : {});
  advance(6_100, true, flow ? sample("at-6_100") : {});
  assert.deepEqual(results(coordinator), [["opening", "miss"]], "notes count from the first start");
  if (how === "pause") { coordinator.pause((wall += 100)); assert.equal(coordinator.resume((wall += 100)).accepted, true); }
  else if (how === "recalibration") {
    advance(6_100, false, { input: input(null, { paused: true, fresh: true }) });
    assert.equal(snap(coordinator).session.state, "paused_tracking");
    // Upstream is no longer asking for a fresh calibration but is not ready yet: Resume drops to calibrating.
    advance(6_100, false, { input: { ...input(null), calibration: { calibrationId: "cal-1", readiness: "calibration_required" } } });
    assert.deepEqual(coordinator.resume((wall += 100)), { accepted: false, reason: "calibration_required" });
    assert.equal(snap(coordinator).session.state, "calibrating");
    advance(6_100, false, { input: input(null) });
    assert.equal(snap(coordinator).session.state, "calibrating", "recalibration waits for a start request");
    assert.equal(coordinator.requestStart((wall += 100)).accepted, true);
  } else {
    advance(6_100, false, { input: input(null, { paused: true, fresh: true }) });
    assert.equal(snap(coordinator).session.state, "paused_tracking");
    advance(6_100, false, { input: input(null) });
  }
  assert.equal(snap(coordinator).session.state, "countdown", `${label} counts down`);
  assert.equal(snap(coordinator).warmup.armed, true, "translucent during the count");
  count(6_100);
  assert.equal(snap(coordinator).session.state, "playing");
  assert.equal(snap(coordinator).warmup.armed, true, "warm-up starts at go");
  assert.equal("live" in snap(coordinator), false, "regular play has no live entry");
  if (!armed) coordinator.setJoinWarmup(false);
  advance(41_700, true, flow ? sample("at-41_700") : {});
  advance(41_900, true, sample("bomb-1", false, [1, 1]));
  advance(42_100, true, sample("bomb-2", false, [1, 1]));
  advance(42_600, true, flow ? sample("at-42_600") : {});
  if (!armed) {
    assert.deepEqual(results(coordinator).at(-1), ["passed", "miss"], "control: the passed note is a miss");
    if (flow) assert.deepEqual(coordinator.getHazardOutcomes().map((entry) => [entry.kind, entry.result]), [["bomb", "contact"]], "control: the bomb is touched");
    continue;
  }
  assert.deepEqual(results(coordinator), [["opening", "miss"]], `${label}: a passed note is not a miss`);
  assert.deepEqual(coordinator.getHazardOutcomes(), [], `${label}: the bomb has no effect`);
  for (const songMs of [44_900, 45_000, 45_100]) advance(songMs, true, sample(`hit-${songMs}`, songMs === 45_000, [songMs < 45_000 ? -0.4 : 1, 1]));
  assert.deepEqual(results(coordinator).at(-1), ["first", "hit"]);
  assert.equal(snap(coordinator).warmup.armed, false);
  assert.equal(snap(coordinator).warmup.excludedThroughMs, hazards.length ? 42_000 : 39_000);
  assert.equal(snap(coordinator).warmup.hazardExcludedThroughMs, 45_500);
  advance(47_000, true, flow ? sample("at-47_000") : {}); // moves the hand away before the later note
  advance(51_000, true, flow ? sample("at-51_000") : {});
  advance(52_000, true, flow ? sample("at-52_000") : {});
  assert.deepEqual(results(coordinator).at(-1), ["later", "miss"], "misses count again after the hit");
  assert.equal("live" in snap(coordinator), false);
}

// Score and combo built before a pause carry through the resume warm-up.
{
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: "resume-combo" });
  coordinator.configureContent(config([hook("one", 5_000), hook("two", 6_000), hook("three", 7_000), hook("passed", 12_000), hook("after", 15_000)]));
  let wall = 0;
  /** @param {number} songMs @param {boolean} playing @param {readonly string[]} [actions] */
  const advance = (songMs, playing, actions = []) => coordinator.advance({ timestampMs: (wall += 100), clock: clock(songMs, playing), input: input(evidence(`combo-${wall}`, wall, actions)) });
  advance(0, false);
  assert.equal(coordinator.requestStart((wall += 100)).accepted, true);
  while (snap(coordinator).session.state === "countdown") advance(0, false);
  for (const songMs of [5_000, 6_000, 7_000]) advance(songMs, true, ["hook_left"]);
  const before = { ...coordinator.getScorePartitions()[0] };
  assert.deepEqual([before.hits, before.combo, before.misses], [3, 3, 0]);
  assert.ok(before.score > 0);
  coordinator.pause((wall += 100));
  assert.equal(coordinator.resume((wall += 100)).accepted, true);
  while (snap(coordinator).session.state === "countdown") advance(7_000, false);
  advance(13_000, true); // "passed" goes by during the warm-up
  const warming = coordinator.getScorePartitions()[0];
  assert.deepEqual([warming.score, warming.combo, warming.maxCombo, warming.misses], [before.score, 3, before.maxCombo, 0]);
  advance(15_000, true, ["hook_left"]);
  const after = coordinator.getScorePartitions()[0];
  assert.deepEqual([after.hits, after.combo, after.maxCombo, after.misses], [4, 4, 4, 0]);
  assert.ok(after.score > before.score);
}

console.log("Live entry: ghost preview, song-time 3-2-1, goLive without reset, go+500 ms exclusion, join start/middle/late, pause and tracking re-entry, join warm-up (no misses or hazards before the first hit), regular-play resume warm-up, and unchanged normal countdown passed.");
