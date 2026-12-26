// @ts-check
//
// 69p6x: a nose sample whose song time equals the prior sample's song time
// (the song clock did not move this frame — e.g. headless media.currentTime
// updates every ~40 ms while frames run every 20 ms) is a HOLD, not a rollback.
// Pre-fix, the obstacle rollback guard `sample.songTimeMs <= prior.songTimeMs`
// cleared occupancy and released hazard contact on every repeated frame, so
// `snapshot.hazardContact.active` flickered true/false while the head stayed
// inside a wall (and Flow re-entered a new contact episode every advancing
// frame). The hold also covers a newer measurement whose derived song time
// drops because its age grew (webcam frame-age jitter) while the session
// timeline did not go backward. Real rollbacks (measurement time not
// increasing, a lower frozen tick, the clock going backward) must still release.
//
// Drives the real session coordinator through its public advance() path for
// both Flow (flow_colliders_v1 walls) and Boxing (boxing_collider_v1 weave
// obstacles).

import assert from "node:assert/strict";
import { createAeroGameplaySessionCoordinator } from "../src/index.js";

const HASH = "a".repeat(64);
const EQUIPMENT_CONFIG_IDENTITY = Object.freeze({ schema: "aerobeat/equipment_config_identity", version: 1, algorithm: "sha256", value: "b".repeat(64) });
const PROFILE_IDENTITY = Object.freeze({ schema: "aerobeat/prototype_tuning_identity", version: 1, profileId: "profile", profileVersion: "1", contentHash: HASH, class: "between_run_ruleset", regenerationRequired: false });

function variant(mode) {
  const rulesetId = mode === "flow" ? "flow_colliders_v1" : "boxing_collider_v1";
  return { variantId: `hold-${mode}`, chartId: `chart-hold-${mode}`, mode, rulesetId, recipeId: null, modifierIds: [], ranked: false, localOnly: true, mapHash: { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: HASH }, scoreIdentityHash: { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: HASH }, provenance: { kind: "imported" } };
}

// Full-height wall in grid column 1 (Flow) / column 0 (Boxing weave_right).
function obstacleEvent(mode, eventId, startMs, endMs) {
  const v = variant(mode);
  const x = mode === "flow" ? 1 : 0;
  const geometry = { x, y: 0, width: 1, height: 3 };
  const gridMask = [x, x + 4, x + 8];
  const base = { schema: "aerobeat/resolved_content_event", version: 3, eventId, variantId: v.variantId, chartId: v.chartId, centerTimestampMs: startMs, intervalStartTimestampMs: startMs, intervalEndTimestampMs: endMs, sourceEventIds: [`source-${eventId}`], gameplayGeometry: { schema: "aerobeat/obstacle_gameplay_geometry", version: 1, coordinateSpace: "aerobeat_top_left_grid", ...geometry }, gridMask };
  if (mode === "flow") return { ...base, type: "obstacle", sourceGeometry: { schema: "aerobeat/obstacle_source_geometry", version: 1, coordinateSpace: "beatsaber_v3_obstacle_rect", kind: "v3_rect", ...geometry } };
  const noseSafeCells = Array.from({ length: 12 }, (_, cell) => cell).filter((cell) => !gridMask.includes(cell));
  return { ...base, type: "weave_right", sourceGeometry: { schema: "aerobeat/obstacle_source_geometry", version: 1, coordinateSpace: "beatsaber_v2_legacy_obstacle", kind: "v2_type_1", ...geometry }, blockedCells: [...gridMask], checkpoint: { kind: "instantaneous", freshnessMs: 150, timingWindowMs: 180, noseSafeCells }, spatialTarget: { targetCell: 5, acceptedSubcells: [], sourceCell: -1 } };
}

/** Boxing: a future punch keeps the session playing past the obstacle window. */
function keeperPunch() {
  const v = variant("boxing");
  return { schema: "aerobeat/resolved_content_event", version: 3, eventId: "hold-keeper", variantId: v.variantId, chartId: v.chartId, centerTimestampMs: 5000, sourceEventIds: ["source-hold-keeper"], type: "straight_left", spatialTarget: { targetCell: 5, acceptedSubcells: [], sourceCell: -1 } };
}

function anchor(name, measured, sx, sy) {
  return { schema: "aerobeat/body_grid_anchor_snapshot", version: 1, anchor: name, calibrationId: "cal-1", measurementTimestampMs: measured, valid: true, confidence: 1, rawX: 0.5, rawY: 0.5, x: (sx + 0.5) / 4, y: (2.5 - sy) / 3, cell: 5, subcell: 20 };
}

function evidence(frameId, measured, nose) {
  return { schema: "aerobeat/gameplay_evidence_snapshot", version: 1, calibrationId: "cal-1", measuredSourceFrameId: frameId, measurementTimestampMs: measured, provenance: "measured", activeBoxingActions: [], anchors: [anchor("nose", measured, ...nose), anchor("left_shoulder", measured, 0, 0), anchor("right_shoulder", measured, 3, 0), anchor("left_elbow", measured, 0, 0), anchor("right_elbow", measured, 3, 0), anchor("left_wrist", measured, -0.4, 1), anchor("right_wrist", measured, 3.4, 1)], entries: [] };
}

function equipmentPoses(mode, sample) {
  return ["left_wrist", "right_wrist"].map((role) => {
    const wrist = sample.anchors.find((entry) => entry.anchor === role);
    return { role, mode, anchor: { x: wrist.x * 4 - 0.5, y: 2.5 - wrist.y * 3, z: 0 }, scale: 1, orientation: { x: 0, y: 0, z: 0, w: 1 }, geometryIdentity: mode === "flow" ? "aerobeat/saber_capsule_v1" : "aerobeat/glove_obb_v1", configIdentity: EQUIPMENT_CONFIG_IDENTITY };
  });
}

const input = (latest) => ({ sourceIdentity: "camera-a", calibration: { calibrationId: "cal-1", readiness: "countdown" }, tracking: { gameplayPaused: false, freshCalibrationRequired: false }, countdownFrozen: false, latestEvidence: latest, straightQualifications: [] });
const clock = (ms, playing) => ({ contextTimeSeconds: ms / 1000, positionSeconds: ms / 1000, playing });

function ready(mode, events) {
  const c = createAeroGameplaySessionCoordinator({ sessionId: `hold-${mode}-${Math.random().toString(36).slice(2)}`, countdownStepMs: 1 });
  c.configureContent({ packageId: "package", selectedVariant: variant(mode), resolvedEvents: events, profileIdentity: PROFILE_IDENTITY });
  c.advance({ timestampMs: 0, clock: clock(0, false), input: input(null) });
  assert.equal(c.requestStart(0).accepted, true);
  c.advance({ timestampMs: 1, clock: clock(0, false) });
  c.advance({ timestampMs: 2, clock: clock(0, false) });
  c.advance({ timestampMs: 3, clock: clock(0, false) });
  assert.equal(c.getSnapshot().session.state, "playing");
  return c;
}

/** One frame: wall/measurement time `wallMs`, song clock `songMs`, measured at `measuredMs` (defaults to wall). */
function send(c, mode, wallMs, songMs, nose, measuredMs = wallMs, frameId = `f-${wallMs}-${songMs}-${measuredMs}`) {
  const sample = evidence(frameId, measuredMs, nose);
  c.advance({ timestampMs: wallMs, clock: clock(songMs, true), input: input(sample), equipmentPoses: equipmentPoses(mode, sample) });
}

/** Advance one frame with a prebuilt evidence object (lets a test republish the same evidence). */
function advanceWith(c, mode, wallMs, songMs, sample) {
  c.advance({ timestampMs: wallMs, clock: clock(songMs, true), input: input(sample), equipmentPoses: equipmentPoses(mode, sample) });
}

/** Frozen evidence: re-publishes one held measured frame under a per-tick frozenTickId. */
function frozenEvidence(heldFrameId, heldMeasuredMs, tick, nose) {
  return { ...evidence(heldFrameId, heldMeasuredMs, nose), provenance: "frozen", frozenTickId: tick };
}

function expectHeld(c, sinceMs, label) {
  assert.deepEqual(c.getSnapshot().hazardContact, { active: true, sinceMs, releasedAtMs: null }, `${label}: contact held, no release`);
}

const outcomesOf = (c, mode) => mode === "flow" ? c.getHazardOutcomes().filter((outcome) => outcome.kind === "wall") : c.getObstacleOutcomes();

/** Leave the wall at `exitSongMs`, run past the 1600 end, and expect exactly one contact episode. */
function expectSingleEpisode(c, mode, sinceMs, exitSongMs, label) {
  send(c, mode, exitSongMs, exitSongMs, OUTSIDE);
  const released = c.getSnapshot().hazardContact;
  assert.equal(released.active, false, `${mode} ${label}: leaving the wall releases contact`);
  assert.equal(released.sinceMs, sinceMs, `${mode} ${label}: release keeps the single episode entry`);
  for (let ms = exitSongMs + 40; ms <= 1680; ms += 40) send(c, mode, ms, ms, OUTSIDE);
  const outcomes = outcomesOf(c, mode);
  assert.deepEqual(outcomes.map((outcome) => [outcome.eventId, outcome.result]), [[`${mode}-wall`, "contact"]], `${mode} ${label}: one contact outcome`);
  assert.equal(outcomes[0].firstContactTimelinePositionMs, sinceMs, `${mode} ${label}: first contact is the single entry`);
  if (mode === "flow") assert.equal(c.getScorePartitions()[0].obstacleContacts, 1, `flow ${label}: exactly one contact episode counted`);
}

const OUTSIDE = Object.freeze([2.5, 1]); // right of both walls
const INSIDE = { flow: Object.freeze([1, 1]), boxing: Object.freeze([0, 1.5]) };
const events = (mode, start, end) => mode === "flow" ? [obstacleEvent(mode, `${mode}-wall`, start, end)] : [obstacleEvent(mode, `${mode}-wall`, start, end), keeperPunch()];

for (const mode of /** @type {const} */ (["flow", "boxing"])) {
  // --- 1. Song time repeats every other frame while the nose stays inside the wall ---
  {
    const c = ready(mode, events(mode, 900, 1600));
    // Frames every 20 ms of measurement time; the song clock only moves every 40 ms.
    const frame = (i) => ({ wallMs: 1000 + 20 * i, songMs: 1000 + 40 * Math.floor(i / 2) });
    send(c, mode, frame(0).wallMs, frame(0).songMs, OUTSIDE);
    send(c, mode, frame(1).wallMs, frame(1).songMs, OUTSIDE);
    assert.equal(c.getSnapshot().hazardContact.active, false, `${mode}: idle before entry`);
    // Entry at i=2 (song 1040); stay inside through i=21 (song 1400), so ten repeated-song frames.
    let sinceMs = null; const flickers = [];
    for (let i = 2; i <= 21; i += 1) {
      const { wallMs, songMs } = frame(i);
      send(c, mode, wallMs, songMs, INSIDE[mode]);
      const hc = c.getSnapshot().hazardContact;
      if (!hc.active || hc.releasedAtMs !== null) flickers.push({ i, songMs, hc });
      if (i === 2) {
        sinceMs = hc.sinceMs;
        assert.ok(typeof sinceMs === "number" && sinceMs >= 1000 && sinceMs <= 1040, `${mode}: entry sinceMs is the clipped crossing (${sinceMs})`);
      } else if (hc.active) assert.equal(hc.sinceMs, sinceMs, `${mode}: sinceMs stays at the single episode entry (frame ${i}, song ${songMs})`);
    }
    assert.deepEqual(flickers, [], `${mode}: hazardContact stays active with zero releases across repeated song times`);
    // Exit (song 1440), then run past the interval end so the wall finalizes.
    send(c, mode, frame(22).wallMs, 1440, OUTSIDE);
    const released = c.getSnapshot().hazardContact;
    assert.equal(released.active, false, `${mode}: leaving the wall releases contact`);
    assert.equal(released.sinceMs, sinceMs, `${mode}: release keeps the episode sinceMs`);
    for (let songMs = 1480, wallMs = frame(22).wallMs + 40; songMs <= 1640; songMs += 40, wallMs += 40) send(c, mode, wallMs, songMs, OUTSIDE);
    if (mode === "flow") {
      const walls = c.getHazardOutcomes().filter((outcome) => outcome.kind === "wall");
      assert.deepEqual(walls.map((outcome) => [outcome.eventId, outcome.result]), [["flow-wall", "contact"]], "flow: one wall contact outcome");
      assert.equal(walls[0].firstContactTimelinePositionMs, sinceMs, "flow: first contact is the single entry");
      assert.equal(c.getScorePartitions()[0].obstacleContacts, 1, "flow: exactly one wall contact episode counted (no re-entry per advancing frame)");
    } else {
      const outcomes = c.getObstacleOutcomes();
      assert.deepEqual(outcomes.map((outcome) => [outcome.eventId, outcome.rulesetId, outcome.result]), [["boxing-wall", "boxing_collider_v1", "contact"]], "boxing: one obstacle contact outcome");
      assert.equal(outcomes[0].firstContactTimelinePositionMs, sinceMs, "boxing: first contact is the single entry");
      // Contact is one continuous interval from entry to the exit crossing (1400..1440); pre-fix
      // the repeated frames severed the segment chain and dropped most of the inside time.
      assert.ok(outcomes[0].contactDurationMs >= 1400 - sinceMs, `boxing: contact duration covers the whole stay (${outcomes[0].contactDurationMs} ms from ${sinceMs})`);
    }
  }

  // --- 2a. Static timeline, newer measurement with a LARGER age: a hold, not a rollback ---
  // Webcam frame-age jitter: the session timeline does not move this frame but the new
  // measurement is older relative to the frame, so its derived song time (timeline - age) drops
  // below the prior's. Through 71996245 this hit the rollback guard and released contact.
  {
    const c = ready(mode, events(mode, 900, 1600));
    send(c, mode, 1000, 1000, OUTSIDE, 990);
    send(c, mode, 1020, 1020, INSIDE[mode], 1010); // age 10 -> sample song 1010
    const sinceMs = c.getSnapshot().hazardContact.sinceMs;
    expectHeld(c, sinceMs, `${mode} age jitter: entry`);
    send(c, mode, 1040, 1020, INSIDE[mode], 1028); // timeline static, age 12 -> sample song 1008
    expectHeld(c, sinceMs, `${mode} age jitter: static timeline, age 10 -> 12 ms`);
    send(c, mode, 1080, 1060, INSIDE[mode], 1050); // timeline 1060, age 30 -> sample song 1030
    expectHeld(c, sinceMs, `${mode} age jitter: timeline moved again`);
    send(c, mode, 1100, 1060, INSIDE[mode], 1060); // timeline static, age 40 -> sample song 1020 (30 ms drop)
    expectHeld(c, sinceMs, `${mode} age jitter: static timeline, larger age jump`);
    send(c, mode, 1120, 1100, INSIDE[mode]);
    expectHeld(c, sinceMs, `${mode} age jitter: next advancing frame`);
    expectSingleEpisode(c, mode, sinceMs, 1140, "age jitter");
  }

  // --- 2d. Timeline ADVANCES but the derived song time still goes backward (age grew more than
  // the timeline moved). The drop is age increase - timeline advance, so it never exceeds the
  // age increase: also a hold. A republish of that evidence must not release either.
  {
    const c = ready(mode, events(mode, 900, 1600));
    send(c, mode, 1000, 1000, OUTSIDE);
    send(c, mode, 1040, 1040, INSIDE[mode]);
    send(c, mode, 1080, 1080, INSIDE[mode]); // age 0 -> sample song 1080
    const sinceMs = c.getSnapshot().hazardContact.sinceMs;
    expectHeld(c, sinceMs, `${mode} advancing-timeline drop: inside`);
    const aged = evidence("aged", 1090, INSIDE[mode]);
    advanceWith(c, mode, 1130, 1100, aged); // timeline +20, age 40 -> sample song 1060 (20 ms drop)
    expectHeld(c, sinceMs, `${mode} advancing-timeline drop: timeline +20, age 0 -> 40 ms`);
    advanceWith(c, mode, 1140, 1120, aged); // republish of the held evidence
    expectHeld(c, sinceMs, `${mode} advancing-timeline drop: republished`);
    send(c, mode, 1160, 1160, INSIDE[mode]);
    expectHeld(c, sinceMs, `${mode} advancing-timeline drop: next advancing frame`);
    expectSingleEpisode(c, mode, sinceMs, 1200, "advancing-timeline drop");
  }

  // --- 2e. Webcam-like 2 s wall hold: ~16.7 ms frames, timeline updates every 40 ms, measurement
  // age jitters 4..36 ms. Zero releases and one contact episode (the browser proof saw 8).
  {
    const c = ready(mode, [obstacleEvent(mode, `${mode}-long-wall`, 900, 3200), ...(mode === "boxing" ? [keeperPunch()] : [])]);
    let seed = 7; const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    send(c, mode, 980, 980, OUTSIDE);
    let sinceMs = null, lastMeasured = 980; const releases = [];
    for (let wallMs = 1000; wallMs <= 3000; wallMs += 50 / 3) {
      const wall = Math.round(wallMs * 1000) / 1000;
      const timeline = 40 * Math.floor(wall / 40);
      const measured = Math.max(lastMeasured + 1, Math.round(wall - 4 - 32 * rand()));
      lastMeasured = measured;
      send(c, mode, wall, timeline, INSIDE[mode], measured);
      const hc = c.getSnapshot().hazardContact;
      if (sinceMs === null && hc.active) sinceMs = hc.sinceMs;
      else if (sinceMs !== null && (!hc.active || hc.sinceMs !== sinceMs || hc.releasedAtMs !== null)) releases.push({ wall, timeline, measured, hc });
    }
    assert.ok(sinceMs !== null, `${mode} webcam hold: contact began`);
    assert.deepEqual(releases.slice(0, 3), [], `${mode} webcam hold: zero releases across a 2 s jittered hold (${releases.length})`);
    send(c, mode, 3020, 3040, OUTSIDE);
    assert.equal(c.getSnapshot().hazardContact.active, false, `${mode} webcam hold: leaving the wall releases`);
    for (let ms = 3080; ms <= 3280; ms += 40) send(c, mode, ms, ms, OUTSIDE);
    const outcomes = outcomesOf(c, mode);
    assert.deepEqual(outcomes.map((outcome) => [outcome.eventId, outcome.result]), [[`${mode}-long-wall`, "contact"]], `${mode} webcam hold: one contact outcome`);
    if (mode === "flow") assert.equal(c.getScorePartitions()[0].obstacleContacts, 1, "flow webcam hold: exactly one contact episode counted");
  }

  // --- 2b. True rollback: measurement time does not increase (new frame id, same measurement) ---
  {
    const c = ready(mode, events(mode, 900, 1600));
    send(c, mode, 1000, 1000, OUTSIDE);
    send(c, mode, 1040, 1040, INSIDE[mode]);
    assert.equal(c.getSnapshot().hazardContact.active, true, `${mode} stale measurement: active inside the wall`);
    send(c, mode, 1080, 1080, INSIDE[mode], 1040, "stale-measurement");
    assert.equal(c.getSnapshot().hazardContact.active, false, `${mode} stale measurement: non-increasing measurement time still releases contact`);
  }

  // --- 2c. Song clock rolls back: session pauses and contact is cleared ---
  {
    const c = ready(mode, events(mode, 900, 1600));
    send(c, mode, 1000, 1000, OUTSIDE);
    send(c, mode, 1040, 1040, INSIDE[mode]);
    assert.equal(c.getSnapshot().hazardContact.active, true, `${mode} clock rollback: active inside the wall`);
    send(c, mode, 1060, 1000, INSIDE[mode]);
    assert.equal(c.getSnapshot().session.state, "paused_manual", `${mode} clock rollback: session pauses`);
    assert.equal(c.getSnapshot().hazardContact.active, false, `${mode} clock rollback: contact released`);
  }

  // --- 3a. Hold, then the SAME evidence is republished on the next frame ---
  // Pre-fix the hold kept the stale pre-hold baseline, so the republish failed the
  // identical-repeat check against it and released contact.
  {
    const c = ready(mode, events(mode, 900, 1600));
    send(c, mode, 1000, 1000, OUTSIDE);
    send(c, mode, 1040, 1040, INSIDE[mode]);
    const sinceMs = c.getSnapshot().hazardContact.sinceMs;
    assert.equal(c.getSnapshot().hazardContact.active, true, `${mode} republish: active after entry`);
    const held = evidence("republished", 1060, INSIDE[mode]);
    advanceWith(c, mode, 1060, 1040, held); // hold: newer measurement, song clock unmoved
    expectHeld(c, sinceMs, `${mode} republish: hold frame`);
    advanceWith(c, mode, 1080, 1080, held); // republish of the held evidence
    expectHeld(c, sinceMs, `${mode} republish: republished frame`);
    send(c, mode, 1100, 1120, INSIDE[mode]);
    expectHeld(c, sinceMs, `${mode} republish: next advancing frame`);
    expectSingleEpisode(c, mode, sinceMs, 1140, "republish");
  }

  // --- 3b. Frozen evidence with increasing ticks while the song time repeats every other frame ---
  // Frozen samples score at age 0, so a new tick on an unmoved clock is a zero-length segment;
  // pre-fix it clipped nothing and the occupied wall pushed an exit.
  {
    const c = ready(mode, events(mode, 900, 1600));
    send(c, mode, 1000, 1000, OUTSIDE);
    send(c, mode, 1040, 1040, INSIDE[mode], 1040, "frozen-source");
    const sinceMs = c.getSnapshot().hazardContact.sinceMs;
    assert.equal(c.getSnapshot().hazardContact.active, true, `${mode} frozen: active after entry`);
    for (let tick = 1; tick <= 12; tick += 1) {
      const wallMs = 1040 + 20 * tick, songMs = 1040 + 40 * Math.floor(tick / 2);
      advanceWith(c, mode, wallMs, songMs, frozenEvidence("frozen-source", 1040, tick, INSIDE[mode]));
      expectHeld(c, sinceMs, `${mode} frozen: tick ${tick} (song ${songMs})`);
    }
    // The held nose leaves the wall on the next frozen tick (song 1320): an analytic exit crossing.
    // (A measured frame after this long freeze would be >150 ms from the held measurement and sever
    // the episode by the existing sample-gap rule, so the exit happens inside the freeze.)
    advanceWith(c, mode, 1300, 1320, frozenEvidence("frozen-source", 1040, 13, OUTSIDE));
    const exited = c.getSnapshot().hazardContact;
    assert.equal(exited.active, false, `${mode} frozen: held nose leaving the wall releases contact`);
    assert.equal(exited.sinceMs, sinceMs, `${mode} frozen: release keeps the single episode entry`);
    assert.ok(exited.releasedAtMs > 1280 && exited.releasedAtMs < 1320, `${mode} frozen: released at the exit crossing (${exited.releasedAtMs})`);
    expectSingleEpisode(c, mode, sinceMs, 1360, "frozen");
  }

  // --- 3c. The obstacle interval end is crossed during a held frame ---
  // The held sample's song time repeats (an older-aged newer measurement) while the session
  // clock passes the wall end; the wall finalizes on the next advancing frame, exactly once.
  {
    const c = ready(mode, events(mode, 900, 1100));
    send(c, mode, 1040, 1040, OUTSIDE);
    send(c, mode, 1080, 1080, INSIDE[mode]);
    const sinceMs = c.getSnapshot().hazardContact.sinceMs;
    assert.equal(c.getSnapshot().hazardContact.active, true, `${mode} end-in-hold: active after entry`);
    // Clock 1110 is past the 1100 end; measured 1090 at wall 1120 is 30 ms old -> sample song 1080 (held).
    send(c, mode, 1120, 1110, INSIDE[mode], 1090);
    expectHeld(c, sinceMs, `${mode} end-in-hold: held frame past the interval end`);
    assert.equal(outcomesOf(c, mode).length, 0, `${mode} end-in-hold: nothing finalizes on the held frame`);
    send(c, mode, 1140, 1140, INSIDE[mode]);
    const outcomes = outcomesOf(c, mode);
    assert.deepEqual(outcomes.map((outcome) => [outcome.eventId, outcome.result]), [[`${mode}-wall`, "contact"]], `${mode} end-in-hold: exactly one contact outcome on the next frame`);
    assert.equal(outcomes[0].firstContactTimelinePositionMs, sinceMs, `${mode} end-in-hold: first contact is the single entry`);
    assert.equal(c.getSnapshot().hazardContact.active, false, `${mode} end-in-hold: contact releases when the wall finalizes`);
    send(c, mode, 1180, 1180, OUTSIDE);
    assert.equal(outcomesOf(c, mode).length, 1, `${mode} end-in-hold: no duplicate outcome on later frames`);
    if (mode === "flow") assert.equal(c.getScorePartitions()[0].obstacleContacts, 1, "flow end-in-hold: one contact episode counted");
  }
}

// yfwdz: a resume warm-up excludes hazards, so a wall already hit is finalized as it arms. The contact
// is recorded exactly once and matches the score partition, for pause and for tracking loss.
for (const mode of ["flow", "boxing"]) for (const how of ["pause", "tracking"]) {
  const label = `${mode} warm-up after ${how}`;
  const c = ready(mode, [obstacleEvent(mode, `${mode}-wall`, 1000, 1600), obstacleEvent(mode, `${mode}-untouched`, 2000, 2400), ...(mode === "boxing" ? [keeperPunch()] : [])]);
  const INSIDE = mode === "flow" ? [1, 1] : [0, 1];
  for (let ms = 960; ms <= 1200; ms += 40) send(c, mode, ms, ms, ms < 1080 ? OUTSIDE : INSIDE);
  assert.equal(c.getSnapshot().hazardContact.active, true, `${label}: the wall is hit`);
  assert.deepEqual(outcomesOf(c, mode), [], `${label}: the wall has not ended`);
  if (how === "pause") { c.pause(1210); assert.equal(c.resume(1220).accepted, true); }
  else {
    c.advance({ timestampMs: 1210, clock: clock(1200, false), input: { ...input(null), tracking: { gameplayPaused: true, freshCalibrationRequired: true } } });
    assert.equal(c.getSnapshot().session.state, "paused_tracking", label);
    c.advance({ timestampMs: 1220, clock: clock(1200, false), input: input(null) });
  }
  assert.equal(c.getSnapshot().session.state, "countdown", label);
  assert.equal(c.getSnapshot().warmup.armed, true, label);
  const recorded = () => outcomesOf(c, mode).map((outcome) => [outcome.eventId, outcome.result]);
  assert.deepEqual(recorded(), [[`${mode}-wall`, "contact"]], `${label}: recorded as the warm-up arms`);
  assert.deepEqual((mode === "flow" ? c.getSnapshot().hazardOutcomes : c.getSnapshot().obstacleOutcomes).map((outcome) => outcome.eventId), [`${mode}-wall`], `${label}: published`);
  for (let ms = 1230; c.getSnapshot().session.state === "countdown"; ms += 2) c.advance({ timestampMs: ms, clock: clock(1200, false) });
  c.setJoinWarmup(false); // hazards are live again: the finalized wall must not count a second time
  for (let ms = 1300; ms <= 1680; ms += 40) send(c, mode, ms, ms, INSIDE);
  assert.deepEqual(recorded(), [[`${mode}-wall`, "contact"]], `${label}: no duplicate after the warm-up`);
  if (mode === "flow") {
    const partition = c.getScorePartitions()[0];
    assert.deepEqual([partition.obstacleContacts, partition.combo], [1, 0], `${label}: partition matches the outcome`);
    assert.equal(outcomesOf(c, mode)[0].consequenceApplied, true, label);
  }
}

console.log("Hazard contact holds through a repeated song time; true rollbacks still release (Flow + Boxing).");
