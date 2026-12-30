// @ts-check
// Judging golden: dense Expert-like Flow and Boxing charts with deterministic synthetic
// pose streams (XR 90 Hz with dropped frames and a stall, webcam 30/15 Hz with latency,
// a reprojector and a source reset) run through the real session coordinator. Every
// judgement, flow slice, hazard outcome and score partition must equal the golden
// captured from the unmodified judge (fixtures/judge-golden-v1.json).
// Edge cases: early/late/late-play hits, wrong direction, absent hands, near misses,
// bombs touched and avoided, guards, notes whose window starts exactly at a measured
// frame or ends exactly at a fresh history's first entry, and a note whose window opens
// at the first fresh post-reset history entry and is hit after the source change.
//   node scripts/validate-judge-golden.js           compare with the golden
//   node scripts/validate-judge-golden.js --write   rewrite the golden (unmodified judge only)
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createAeroGameplaySessionCoordinator, defaultFlowColliderSettings, defaultBoxingColliderSettings, boxingColliderTargetCenter, xrFlowRowY } from "../src/index.js";
import { pushPoseHistory, resolvePoseAt, sweptSaberContactsFlowTarget, sweptGloveObbContactsBoxingTarget } from "../src/equipment-pose-collision.js";
import { resolveSaberColliderParts, resolveGloveColliderParts } from "@aerobeat/web-contracts";

const GOLDEN = new URL("../fixtures/judge-golden-v1.json", import.meta.url);
const HASH = "a".repeat(64);
const CONFIG_IDENTITY = Object.freeze({ schema: "aerobeat/equipment_config_identity", version: 1, algorithm: "sha256", value: "b".repeat(64) });
const SLICE = Symbol.for("aerobeat.web-gameplay.internal-flow-slice");

/** Small deterministic PRNG (mulberry32). @param {number} seed */
function random(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// Local quaternion math so the inputs never depend on the code under test.
const axisAngle = (x, y, z, degrees) => { const h = degrees * Math.PI / 360, s = Math.sin(h); return { x: x * s, y: y * s, z: z * s, w: Math.cos(h) }; };
const mul = (a, b) => ({ x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x, z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w, w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z });
const unit = (q) => { const l = Math.hypot(q.x, q.y, q.z, q.w); return { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l }; };

const DIRS = { up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0], "up-left": [-Math.SQRT1_2, Math.SQRT1_2], "up-right": [Math.SQRT1_2, Math.SQRT1_2], "down-left": [-Math.SQRT1_2, -Math.SQRT1_2], "down-right": [Math.SQRT1_2, -Math.SQRT1_2] };
// VR Flow aims at the Beat Saber row heights the VR judge uses (5ovqk).
const cellXY = (placement, xr = false) => [placement % 4, xr ? xrFlowRowY[Math.floor(placement / 4)] : 2 - Math.floor(placement / 4)];
const REST = { left: [-0.7, 0.4, 0.4], right: [3.7, 0.4, 0.4] };

/** Piecewise-linear hand path through sorted keyframes [t, x, y, z]. */
function track(frames, hand) {
  const keys = [...frames].sort((a, b) => a[0] - b[0]);
  const rest = REST[hand];
  return (t) => {
    if (keys.length === 0 || t <= keys[0][0]) return keys.length ? keys[0].slice(1) : rest;
    for (let i = 0; i < keys.length - 1; i += 1) if (t <= keys[i + 1][0]) { const [t0, ...a] = keys[i], [t1, ...b] = keys[i + 1]; const p = t1 === t0 ? 1 : (t - t0) / (t1 - t0); return a.map((v, k) => v + (b[k] - v) * p); }
    return keys[keys.length - 1].slice(1);
  };
}
/** Swing [from -> to] centred on time ts, resting before and after. */
function swing(keys, hand, ts, from, to, halfMs = 55) {
  const r = REST[hand];
  keys.push([ts - halfMs - 90, ...r], [ts - halfMs, ...from], [ts + halfMs, ...to], [ts + halfMs + 90, ...r]);
}

function flowChart(seed, { durationMs = 20000, startMs = 1500, stepMs = 125, xr }) {
  const rnd = random(seed), events = [], keys = { left: [], right: [] }, absent = { left: false, right: false };
  const dirNames = Object.keys(DIRS);
  let n = 0;
  for (let center = startMs; center < startMs + durationMs; center += stepMs, n += 1) {
    const hand = n % 2 ? "right" : "left";
    if (n % 11 === 7) {
      // Bomb: about half are touched by this hand's wrist, the rest avoided.
      const placement = [0, 3, 8, 11, 1, 2][n % 6], [bx, by] = cellXY(placement, xr);
      events.push({ eventId: `b${n}`, centerTimestampMs: center, type: "bomb", placement });
      if (rnd() < 0.5) keys[hand].push([center - 70, ...REST[hand]], [center - 10, bx, by, 0.2], [center + 10, bx, by, 0.2], [center + 70, ...REST[hand]]);
      continue;
    }
    const placement = [4, 5, 6, 7, 1, 2, 9, 10][Math.floor(rnd() * 8)], direction = dirNames[Math.floor(rnd() * dirNames.length)];
    events.push({ eventId: `n${n}`, centerTimestampMs: center, type: "note", hand, placement, direction });
    const [cx, cy] = cellXY(placement, xr), [dx, dy] = DIRS[direction], z = xr ? 0.1 : 0;
    const from = [cx - dx * 0.9, cy - dy * 0.9, z], to = [cx + dx * 0.9, cy + dy * 0.9, z];
    if (absent[hand]) { absent[hand] = false; continue; }
    const roll = rnd();
    if (roll < 0.4) swing(keys[hand], hand, center, from, to);
    else if (roll < 0.55) swing(keys[hand], hand, center - 40 - rnd() * 100, from, to); // early
    else if (roll < 0.67) swing(keys[hand], hand, center + 40 + rnd() * 130, from, to); // late
    else if (roll < 0.73) { swing(keys[hand], hand, center + 260 + rnd() * 420, from, to); absent[hand] = true; } // late in the Play deadline
    else if (roll < 0.81) swing(keys[hand], hand, center, to, from); // wrong direction
    else if (roll < 0.87) keys[hand].push([center - 80, ...REST[hand]], [center - 20, cx + 0.62, cy + 0.62, z], [center + 20, cx + 0.62, cy + 0.62, z], [center + 80, ...REST[hand]]); // hover near the edge
    else if (roll < 0.93) swing(keys[hand], hand, center - 178 + rnd() * 8, from, to, 12); // brushes the window start
    // else absent: the hand stays at rest
  }
  return { events, keys };
}

function boxingChart(seed, { durationMs = 20000, startMs = 1500, stepMs = 125, xr }) {
  const rnd = random(seed), events = [], keys = { left: [], right: [] };
  const reach = { topRowReachWU: defaultBoxingColliderSettings.topRowReachWU, bottomRowReachWU: defaultBoxingColliderSettings.bottomRowReachWU };
  let n = 0;
  for (let center = startMs; center < startMs + durationMs; center += stepMs, n += 1) {
    if (n % 13 === 9) {
      const row = [0, 1, 2][n % 3], leftCell = row * 4, rightCell = row * 4 + 3;
      events.push({ eventId: `g${n}`, centerTimestampMs: center, type: "guard", guardTarget: { leftCell, rightCell } });
      if (rnd() < 0.7) for (const [hand, cell] of [["left", leftCell], ["right", rightCell]]) { const t = boxingColliderTargetCenter(cell, reach); keys[hand].push([center - 120, ...REST[hand]], [center - 40, t.x, t.y, 0], [center + 40, t.x, t.y, 0], [center + 120, ...REST[hand]]); }
      continue;
    }
    const hand = n % 2 ? "right" : "left", family = ["straight", "hook", "uppercut"][Math.floor(rnd() * 3)];
    const placement = family === "hook" ? (hand === "left" ? [4, 0, 8] : [7, 3, 11])[Math.floor(rnd() * 3)] : [5, 6, 1, 2, 9, 10][Math.floor(rnd() * 6)];
    const action = `${family}_${hand}`;
    events.push({ eventId: `p${n}`, centerTimestampMs: center, type: action, spatialTarget: { targetCell: placement, acceptedSubcells: [], sourceCell: -1 } });
    const t = boxingColliderTargetCenter(placement, reach), inward = hand === "left" ? 1 : -1;
    const path = family === "straight" ? [[t.x, t.y, xr ? 0.9 : 0], [t.x, t.y, xr ? -0.9 : 0]]
      : family === "hook" ? [[t.x - inward * 0.9, t.y, 0], [t.x + inward * 0.5, t.y, 0]]
        : [[t.x, t.y - 0.9, 0], [t.x, t.y + 0.5, 0]];
    const roll = rnd();
    if (roll < 0.45) swing(keys[hand], hand, center, path[0], path[1]);
    else if (roll < 0.6) swing(keys[hand], hand, center - 40 - rnd() * 110, path[0], path[1]); // early
    else if (roll < 0.75) swing(keys[hand], hand, center + 40 + rnd() * 120, path[0], path[1]); // late
    else if (roll < 0.85) swing(keys[hand], hand, center, path[1], path[0]); // wrong direction
    else if (roll < 0.92) swing(keys[hand], hand, center - 176 + rnd() * 6, path[0], path[1], 14); // window start
    // else absent
  }
  return { events, keys };
}

const resolved = (variantId, chartId, raw) => raw.map((event) => {
  const { eventId, centerTimestampMs, ...rest } = event;
  return { schema: "aerobeat/resolved_content_event", version: 3, eventId, variantId, chartId, centerTimestampMs, sourceEventIds: [`s-${eventId}`], ...rest };
});
const variant = (mode, rulesetId) => ({ variantId: `golden-${mode}`, chartId: `golden-${mode}-chart`, mode, rulesetId, recipeId: null, modifierIds: [], ranked: false, localOnly: true, mapHash: { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: HASH }, scoreIdentityHash: { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: HASH }, provenance: { kind: "imported" } });
const anchor = (name, calibrationId, measured, sx, sy) => {
  const x = (sx + 0.5) / 4, y = (2.5 - sy) / 3, onGrid = x >= 0 && x <= 1 && y >= 0 && y <= 1;
  return { schema: "aerobeat/body_grid_anchor_snapshot", version: 1, anchor: name, calibrationId, measurementTimestampMs: measured, valid: true, confidence: 1, rawX: x, rawY: y, x, y, cell: onGrid ? Math.min(2, Math.floor(y * 3)) * 4 + Math.min(3, Math.floor(x * 4)) : null, subcell: onGrid ? Math.min(5, Math.floor(y * 6)) * 8 + Math.min(7, Math.floor(x * 8)) : null };
};

/**
 * Run one scenario through the real coordinator.
 * @param {{name:string,mode:"flow"|"boxing",input:"xr"|"camera",seed:number,frameMs:number,latencyMs?:number,reproject?:boolean,sourceResetAtMs?:number|null,resetBoundaryNote?:boolean}} scenario
 */
function run(scenario) {
  const { name, mode, input, seed, frameMs, latencyMs = 0, reproject = false, sourceResetAtMs = null, resetBoundaryNote = false } = scenario;
  const xr = input === "xr";
  const chart = mode === "flow" ? flowChart(seed, { xr }) : boxingChart(seed, { xr });
  const songEndMs = 1500 + 20000 + 1300;
  // Frame schedule: steady cadence, short drops every 97 frames and one 300 ms stall.
  const frames = []; for (let t = 10 + latencyMs, i = 0; t < songEndMs; i += 1) { frames.push(t); t += frameMs * (i % 97 === 50 ? 4 : 1) + (i === 600 ? 300 : 0); }
  // Boundary notes: windows that start exactly at a measured frame or end exactly at a fresh history's first entry.
  const raw = [...chart.events];
  if (mode === "flow") {
    for (const k of [130, 410, 777, 1201]) if (frames[k] !== undefined) raw.push({ eventId: `edge-start-${k}`, centerTimestampMs: frames[k] - latencyMs + 180, type: "note", hand: k % 2 ? "right" : "left", placement: 5, direction: "down" });
    if (sourceResetAtMs !== null && resetBoundaryNote) {
      // A source change clears the pose history at the first frame past the reset and does not
      // record that frame; the next frame is the first fresh entry. The reset-boundary note opens
      // its window exactly at that entry (center = entry + timingWindowMs), so no pre-reset sample
      // can reach it and its hit must come from the fresh history. This helper runs before the
      // chart, whose own notes on the same hand come first in a tie; placement 5 is the cell the
      // fresh left-hand track is in at that entry, so the contact is the fresh entry itself.
      // The original edge-end-reset note (center 1000 ms before the next frame's measurement, so
      // its after-window ends at the fresh entry) stays in flow-camera-expert; there it is hit by
      // pre-reset samples.
      const firstReset = frames.findIndex((t) => t > sourceResetAtMs);
      const firstFresh = frames[firstReset + 1] - latencyMs;
      raw.push({ eventId: "edge-reset-boundary", centerTimestampMs: firstFresh + Number(defaultFlowColliderSettings.timingWindowMs), type: "note", hand: "left", placement: 5, direction: "left" });
    } else if (sourceResetAtMs !== null) { const first = frames.find((t) => t > sourceResetAtMs); const next = frames[frames.indexOf(/** @type {number} */ (first)) + 1]; raw.push({ eventId: "edge-end-reset", centerTimestampMs: next - latencyMs - 1000, type: "note", hand: "left", placement: 6, direction: "up" }); }
  }
  raw.sort((a, b) => a.centerTimestampMs - b.centerTimestampMs || (a.eventId < b.eventId ? -1 : 1));
  const tracks = { left: track(chart.keys.left, "left"), right: track(chart.keys.right, "right") };
  const projector = (pose, context) => ({ ...pose, orientation: unit(mul(pose.orientation, axisAngle(0, 0, 1, Math.max(-20, Math.min(20, context.tangent.x * 4))))) });
  const c = createAeroGameplaySessionCoordinator({ sessionId: `golden-${name}`, countdownStepMs: 1, ...(reproject ? { reprojectEquipmentPose: projector } : {}) });
  const flowSettings = defaultFlowColliderSettings;
  c.configureContent({ packageId: `golden-${name}`, selectedVariant: variant(mode, mode === "flow" ? "flow_colliders_v1" : "boxing_collider_v1"), resolvedEvents: resolved(`golden-${mode}`, `golden-${mode}-chart`, raw), profileIdentity: { schema: "aerobeat/prototype_tuning_identity", version: 1, profileId: "golden", profileVersion: "1", contentHash: HASH, class: "between_run_ruleset", regenerationRequired: false }, ...(mode === "flow" ? { flowColliderSettings: flowSettings } : { boxingColliderSettings: defaultBoxingColliderSettings }) });
  const clock = (ms, playing) => ({ contextTimeSeconds: ms / 1000, positionSeconds: ms / 1000, playing });
  const inputFor = (source, measured, evidence) => ({ sourceIdentity: source, calibration: { calibrationId: "cal-g", readiness: "countdown" }, tracking: { gameplayPaused: false, freshCalibrationRequired: false }, countdownFrozen: false, latestEvidence: evidence, straightQualifications: [] });
  c.advance({ timestampMs: 0, clock: clock(0, false), input: inputFor("src-a", 0, null) });
  assert.equal(c.requestStart(0, { schema: "aerobeat/gameplay_session_start", version: 1, purpose: "play", ...(xr ? { input: "xr" } : {}) }).accepted, true, `${name}: start`);
  for (const ts of [1, 2, 3]) c.advance({ timestampMs: ts, clock: clock(0, false) });
  assert.equal(c.getSnapshot().session.state, "playing", `${name}: playing`);
  const saberScale = xr ? 1 / (1 - 0.12) / 0.4 / 0.75 : 1;
  const scale = mode === "flow" ? saberScale : xr ? 0.75 : 1;
  const flowBase = xr ? axisAngle(0, 1, 0, 90) : axisAngle(0, 0, 1, 90);
  for (const [i, wall] of frames.entries()) {
    const measured = wall - latencyMs, source = sourceResetAtMs !== null && wall > sourceResetAtMs ? "src-b" : "src-a";
    const hands = {};
    for (const hand of /** @type {const} */ (["left", "right"])) {
      const [sx, sy, z] = tracks[hand](measured);
      const tilt = 28 * Math.sin(measured / 170 + (hand === "left" ? 0 : 1.3)), roll = 15 * Math.sin(measured / 230);
      const orientation = mode === "flow" ? unit(mul(mul(flowBase, axisAngle(1, 0, 0, tilt)), axisAngle(0, 0, 1, roll))) : xr ? unit(axisAngle(0, 1, 0, tilt)) : { x: 0, y: 0, z: 0, w: 1 };
      hands[hand] = { sx, sy, z: xr ? Math.max(-4, Math.min(4, z)) : 0, orientation };
    }
    const anchors = [anchor("nose", "cal-g", measured, 1.5, 2), anchor("left_wrist", "cal-g", measured, hands.left.sx, hands.left.sy), anchor("right_wrist", "cal-g", measured, hands.right.sx, hands.right.sy)];
    const evidence = { schema: "aerobeat/gameplay_evidence_snapshot", version: 1, calibrationId: "cal-g", measuredSourceFrameId: `${source}:frame:${i}`, measurementTimestampMs: measured, provenance: "measured", activeBoxingActions: [], anchors, entries: [] };
    const equipmentPoses = ["left_wrist", "right_wrist"].map((role) => { const w = anchors.find((a) => a.anchor === role), h = hands[role === "left_wrist" ? "left" : "right"]; return { role, mode, anchor: { x: w.x * 4 - 0.5, y: 2.5 - w.y * 3, z: h.z }, scale, orientation: h.orientation, geometryIdentity: mode === "flow" ? "aerobeat/saber_capsule_v1" : "aerobeat/glove_obb_v1", configIdentity: CONFIG_IDENTITY }; });
    c.advance({ timestampMs: wall, clock: clock(wall, true), input: inputFor(source, measured, evidence), equipmentPoses });
  }
  const judgements = c.getJudgements().map((j) => [j.eventId, j.result, j.tier, j.timingOffsetMs, j.committedTimelinePositionMs, j.evidenceTimestampMs, [...j.diagnostics].join(",")]);
  const slices = mode === "flow" ? judgements.filter((j) => j[1] === "hit").map((j) => [j[0], c[SLICE](j[0])]) : [];
  const hazards = c.getHazardOutcomes().map((h) => [h.eventId, h.kind, h.result, h.committedTimelinePositionMs, h.consequenceApplied]);
  const partitions = c.getScorePartitions();
  const counts = {};
  for (const j of judgements) { const key = `${j[1]}:${j[2]}${j[6] ? `:${j[6]}` : ""}`; counts[key] = (counts[key] ?? 0) + 1; }
  for (const h of hazards) { const key = `${h[1]}:${h[2]}`; counts[key] = (counts[key] ?? 0) + 1; }
  return JSON.parse(JSON.stringify({ name, frames: frames.length, events: raw.length, counts, judgements, slices, hazards, partitions }));
}


/**
 * Bit-exact pose probe: interpolated/reprojected poses and their collider parts over irregular
 * histories (shortest-path flips, near-equal orientations, changing scale), plus direct swept
 * calls at windows touching the history ends. JSON keeps every double exactly.
 */
function poseProbe() {
  const rnd = random(99), out = [];
  for (const mode of /** @type {const} */ (["flow", "boxing"])) {
    let history = Object.freeze([]), t = 1000, q = unit({ x: rnd() - 0.5, y: rnd() - 0.5, z: rnd() - 0.5, w: rnd() - 0.5 });
    for (let i = 0; i < 48; i += 1) {
      t += [3, 11, 11, 17, 33, 67, 140][Math.floor(rnd() * 7)];
      const turn = i % 9 === 4 ? axisAngle(1, 0, 0, 0.01) : axisAngle(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5, (rnd() - 0.5) * 120);
      q = unit(mul(q, turn)); const flipped = i % 5 === 2 ? { x: -q.x, y: -q.y, z: -q.z, w: -q.w } : q;
      const pose = Object.freeze({ role: "left_wrist", mode, anchor: Object.freeze({ x: rnd() * 5 - 1, y: rnd() * 4 - 1, z: rnd() * 2 - 1 }), scale: 0.5 + rnd() * 2.5, orientation: Object.freeze(flipped), geometryIdentity: mode === "flow" ? "aerobeat/saber_capsule_v1" : "aerobeat/glove_obb_v1", configIdentity: CONFIG_IDENTITY });
      history = pushPoseHistory(history, pose, t, 100000);
    }
    const projector = (pose, context) => ({ ...pose, anchor: { x: pose.anchor.x + context.tangent.x * 1e-3, y: pose.anchor.y, z: pose.anchor.z }, orientation: unit(mul(pose.orientation, axisAngle(0, 0, 1, 7))) });
    const volumes = [{ scale: 0.5, depthForward: 1, depthBackward: 1, depthBackwardAthleteFacing: false }, { scale: 1, depthForward: 1.5, depthBackward: 0.5, depthBackwardAthleteFacing: true }, { scale: 1, depthForward: 1, depthBackward: 0 }];
    const parts = (pose) => volumes.map((volume) => (mode === "flow" ? resolveSaberColliderParts : resolveGloveColliderParts)(pose, volume).map((p) => [p.start.x, p.start.y, p.start.z, p.end.x, p.end.y, p.end.z, p.axis.x, p.axis.y, p.axis.z, p.radius]));
    const flat = (pose) => [pose.anchor.x, pose.anchor.y, pose.anchor.z, pose.scale, pose.orientation.x, pose.orientation.y, pose.orientation.z, pose.orientation.w];
    for (let at = history[0].t - 5; at <= history[history.length - 1].t + 5; at += 7.3) {
      const plain = resolvePoseAt(history, at), projected = resolvePoseAt(history, at, projector);
      out.push([mode, at, flat(plain), flat(projected), parts(plain), parts(projected)]);
    }
    for (const entry of history) out.push([mode, entry.t, flat(resolvePoseAt(history, entry.t))]);
    // Direct swept calls whose windows end/start exactly at, just inside or just outside the history.
    const first = history[0].t, last = history[history.length - 1].t;
    for (const center of [first - 181, first - 180, first - 179.999, first - 1000, first - 1000.001, first, (first + last) / 2, last + 179.999, last + 180, last + 180.001]) {
      for (const afterWindowMs of [null, center + 1000]) for (const placement of [1, 5, 6, 10]) {
        const event = Object.freeze({ eventId: `probe-${placement}`, centerTimestampMs: center, placement, hand: "left", type: "note" });
        const flow = mode === "flow" ? [sweptSaberContactsFlowTarget(event, history, 180, volumes[0], afterWindowMs), sweptSaberContactsFlowTarget(event, history, 180, volumes[0], afterWindowMs, projector), sweptSaberContactsFlowTarget(event, history, 180, volumes[0], afterWindowMs, undefined, undefined, undefined, true)] : [];
        const target = Object.freeze({ centerTimestampMs: center, x: placement % 4, y: 2 - Math.floor(placement / 4), halfSize: 0.65, halfDepth: 0.35 });
        const boxing = mode === "boxing" ? [sweptGloveObbContactsBoxingTarget(target, history, 180, volumes[1], afterWindowMs, undefined, event), sweptGloveObbContactsBoxingTarget({ centerTimestampMs: center, x: target.x, y: target.y }, history, 180, volumes[2], afterWindowMs, projector)] : [];
        out.push([mode, "swept", center, afterWindowMs, placement, flow, boxing]);
      }
    }
  }
  return JSON.parse(JSON.stringify(out));
}

const scenarios = [
  { name: "flow-xr-expert", mode: "flow", input: "xr", seed: 11, frameMs: 11 },
  { name: "flow-camera-expert", mode: "flow", input: "camera", seed: 23, frameMs: 33, latencyMs: 45, sourceResetAtMs: 11000 },
  { name: "flow-camera-reprojected", mode: "flow", input: "camera", seed: 37, frameMs: 67, latencyMs: 30, reproject: true },
  { name: "boxing-xr-expert", mode: "boxing", input: "xr", seed: 41, frameMs: 11 },
  { name: "boxing-camera-expert", mode: "boxing", input: "camera", seed: 53, frameMs: 33, latencyMs: 45 },
  // Same flow stream as flow-camera-expert, but only the note whose window opens at the first
  // fresh post-reset history entry is added, so its hit can only come from post-reset samples.
  { name: "flow-camera-reset-boundary", mode: "flow", input: "camera", seed: 23, frameMs: 33, latencyMs: 45, sourceResetAtMs: 11000, resetBoundaryNote: true }
];
const started = performance.now();
const results = scenarios.map((scenario) => run(/** @type {never} */ (scenario)));
const poses = poseProbe();
const elapsedMs = Math.round(performance.now() - started);
if (process.argv.includes("--write")) {
  writeFileSync(GOLDEN, `${JSON.stringify({ schema: "aerobeat/judge-golden", version: 1, note: "Captured from the unmodified judge (web-gameplay 2746016 + web-contracts 9b3a5a1), then the intended VR Flow note-depth (zguc4) , Beat Saber note box, VR Beat Saber row heights and the ±60° direction allowance (5ovqk) and the webcam Boxing depth box (z0sc2), the 250 ms VR Flow early window, the 200 ms VR punch look-back and VR Flow blade-tip direction (3mzap) scoring changes. Do not regenerate to make a perf change pass.", results, poses })}\n`);
  for (const r of results) console.log(r.name, r.frames, "frames", r.events, "events", JSON.stringify(r.counts));
  console.log(`pose probe: ${poses.length} rows`);
  console.log(`wrote ${GOLDEN.pathname} (${elapsedMs} ms)`);
} else {
  const golden = JSON.parse(readFileSync(GOLDEN, "utf8"));
  assert.equal(golden.results.length, results.length, "scenario count");
  for (const [index, result] of results.entries()) {
    const expected = golden.results[index];
    assert.equal(result.name, expected.name);
    assert.deepEqual(result.counts, expected.counts, `${result.name}: hit/miss/hazard counts`);
    assert.deepEqual(result.judgements, expected.judgements, `${result.name}: per-event judgement sequence`);
    assert.deepEqual(result.slices, expected.slices, `${result.name}: flow slices`);
    assert.deepEqual(result.hazards, expected.hazards, `${result.name}: hazard outcomes`);
    assert.deepEqual(result.partitions, expected.partitions, `${result.name}: scores`);
    assert.deepEqual(result, expected, `${result.name}: complete result`);
    console.log(`ok ${result.name}: ${result.judgements.length} judgements, ${result.hazards.length} hazards ${JSON.stringify(result.counts)}`);
  }
  assert.equal(poses.length, golden.poses.length, "pose probe rows");
  for (const [index, row] of poses.entries()) assert.deepEqual(row, golden.poses[index], `pose probe row ${index} (${row[0]} t=${row[1]})`);
  console.log(`ok pose probe: ${poses.length} rows bit-identical`);
  // Reset boundary: the note that opens at the first fresh post-reset history entry is judged
  // after the source change at 11000 ms, against that fresh history only.
  const resetScenario = scenarios.find((scenario) => scenario.name === "flow-camera-reset-boundary");
  assert.ok(resetScenario && resetScenario.sourceResetAtMs !== null && resetScenario.sourceResetAtMs !== undefined, "reset boundary scenario");
  const resetResult = results.find((result) => result.name === "flow-camera-reset-boundary");
  assert.ok(resetResult, "reset boundary result");
  const firstReset = framesOf(resetScenario).findIndex((t) => t > Number(resetScenario.sourceResetAtMs));
  const firstFresh = framesOf(resetScenario)[firstReset + 1] - Number(resetScenario.latencyMs ?? 0);
  const boundaryCentre = firstFresh + Number(defaultFlowColliderSettings.timingWindowMs);
  // Judgement row: [eventId, result, tier, timingOffsetMs, committedTimelinePositionMs, evidenceTimestampMs, diagnostics].
  const boundary = resetResult.judgements.find((row) => row[0] === "edge-reset-boundary");
  assert.ok(boundary, "reset boundary: the note is judged");
  assert.equal(boundary[1], "hit", "reset boundary: the note is hit");
  assert.ok(Number(boundary[4]) > 11000, "reset boundary: judged after the source change at 11000 ms");
  assert.ok(Number(boundary[5]) >= firstFresh, "reset boundary: hit evidence comes from the fresh post-reset history");
  // The reported evidence timestamp is the frame that committed the hit; the hit time itself is
  // the centre plus the timing offset, which must not be earlier than the fresh entry.
  const hitAt = boundaryCentre + Number(boundary[3]);
  assert.ok(hitAt >= firstFresh, "reset boundary: the hit time is at or after the fresh post-reset entry");
  console.log(`ok reset boundary: edge-reset-boundary hit at ${hitAt} ms (centre ${boundaryCentre} ms, first fresh entry ${firstFresh} ms, offset ${boundary[3]} ms), committed ${boundary[4]} ms after the 11000 ms source change`);
  console.log(`judge golden: ${results.length}/${results.length} scenarios identical (${elapsedMs} ms)`);
}

/**
 * Frame schedule of one scenario, mirroring run().
 * @param {{frameMs:number,latencyMs?:number}} scenario
 * @returns {number[]}
 */
function framesOf(scenario) {
  const { frameMs, latencyMs = 0 } = scenario;
  const songEndMs = 1500 + 20000 + 1300;
  const frames = []; for (let t = 10 + latencyMs, i = 0; t < songEndMs; i += 1) { frames.push(t); t += frameMs * (i % 97 === 50 ? 4 : 1) + (i === 600 ? 300 : 0); }
  return frames;
}
