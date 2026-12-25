// @ts-check
// aerobeat-web-assembly-t4ia3 micro-benchmark (not part of npm test): ms per advance for a
// synthetic Flow Expert VR session (90 Hz, about 5.5 notes a second, bombs and walls, one snapshot
// listener). Chart and hand generators are those of validate-frame-work.js.
//   node scripts/bench-flow-expert.js [path/to/src/index.js of the tree to measure] [rounds]
// Rounds 0 prints a hash of every published snapshot instead, to compare two trees.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const { createAeroGameplaySessionCoordinator, defaultFlowColliderSettings, defaultBoxingColliderSettings, boxingColliderTargetCenter } = await import(pathToFileURL(resolve(process.argv[2] ?? new URL("../src/index.js", import.meta.url).pathname)).href);
const HASH = "a".repeat(64);
const CONFIG_IDENTITY = Object.freeze({ schema: "aerobeat/equipment_config_identity", version: 1, algorithm: "sha256", value: "b".repeat(64) });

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
const cellXY = (placement) => [placement % 4, 2 - Math.floor(placement / 4)];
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

/** @param {number} seed @param {any} options */
function flowChart(seed, { durationMs = 20000, startMs = 1500, stepMs = 180, xr }) {
  const rnd = random(seed), events = [], keys = { left: [], right: [] }, absent = { left: false, right: false };
  const dirNames = Object.keys(DIRS);
  let n = 0;
  for (let center = startMs; center < startMs + durationMs; center += stepMs, n += 1) {
    const hand = n % 2 ? "right" : "left";
    if (n % 11 === 7) {
      // Bomb: about half are touched by this hand's wrist, the rest avoided.
      const placement = [0, 3, 8, 11, 1, 2][n % 6], [bx, by] = cellXY(placement);
      events.push({ eventId: `b${n}`, centerTimestampMs: center, type: "bomb", placement });
      if (rnd() < 0.5) keys[hand].push([center - 70, ...REST[hand]], [center - 10, bx, by, 0.2], [center + 10, bx, by, 0.2], [center + 70, ...REST[hand]]);
      continue;
    }
    const placement = [4, 5, 6, 7, 1, 2, 9, 10][Math.floor(rnd() * 8)], direction = dirNames[Math.floor(rnd() * dirNames.length)];
    events.push({ eventId: `n${n}`, centerTimestampMs: center, type: "note", hand, placement, direction });
    const [cx, cy] = cellXY(placement), [dx, dy] = DIRS[direction], z = xr ? 0.1 : 0;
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

function boxingChart(seed, { durationMs = 20000, startMs = 1500, stepMs = 180, xr }) {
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


/** Walls or squats/weaves every 2 s. */
function obstacles(mode, durationMs) {
  const out = [];
  for (let t = 2062, i = 0; t < durationMs; t += 2000, i += 1) {
    const x = i % 2 ? 0 : 3, cells = [x, x + 4, x + 8];
    const sourceGeometry = { schema: "aerobeat/obstacle_source_geometry", version: 1, coordinateSpace: "beatsaber_v3_obstacle_rect", kind: "v3_rect", x, y: 0, width: 1, height: 3 };
    const gameplayGeometry = { schema: "aerobeat/obstacle_gameplay_geometry", version: 1, coordinateSpace: "aerobeat_top_left_grid", x, y: 0, width: 1, height: 3 };
    const common = { eventId: `w${i}`, centerTimestampMs: t, intervalStartTimestampMs: t, intervalEndTimestampMs: t + 400, sourceGeometry, gameplayGeometry, gridMask: cells };
    if (mode === "flow") out.push({ ...common, type: "obstacle" });
    else out.push({ ...common, type: x === 0 ? "weave_right" : "weave_left", blockedCells: cells, checkpoint: { kind: "instantaneous", timingWindowMs: 180, noseSafeCells: Array.from({ length: 12 }, (_, c) => c).filter((c) => !cells.includes(c)) } });
  }
  return out;
}

/** @param {{name:string,mode:"flow"|"boxing",input:"xr"|"camera",seed:number,frameMs:number,durationMs:number,future?:number,interrupt?:boolean}} scenario @param {(tick:()=>unknown)=>void} step @param {(c:any)=>void} [after] */
function run(scenario, step, after) {
  const { name, mode, input, seed, frameMs, durationMs, future = 0, interrupt = false } = scenario;
  const xr = input === "xr";
  const chart = mode === "flow" ? flowChart(seed, { xr, durationMs }) : boxingChart(seed, { xr, durationMs });
  const raw = [...chart.events, ...obstacles(mode, durationMs)];
  // A longer song: notes far beyond the played part.
  for (let i = 0; i < future; i += 1) { const source = chart.events[i % chart.events.length]; raw.push({ ...source, eventId: `future${i}`, centerTimestampMs: durationMs + 60000 + i * 125 }); }
  raw.sort((a, b) => a.centerTimestampMs - b.centerTimestampMs || (a.eventId < b.eventId ? -1 : 1));
  const tracks = { left: track(chart.keys.left, "left"), right: track(chart.keys.right, "right") };
  const c = createAeroGameplaySessionCoordinator({ sessionId: `frame-${name}`, countdownStepMs: 1 });
  let published = 0; c.subscribe((snapshot) => { published += snapshot.judgements.length; });
  c.configureContent({ packageId: `frame-${name}`, selectedVariant: variant(mode, mode === "flow" ? "flow_colliders_v1" : "boxing_collider_v1"), resolvedEvents: resolved(`golden-${mode}`, `golden-${mode}-chart`, raw), profileIdentity: { schema: "aerobeat/prototype_tuning_identity", version: 1, profileId: "golden", profileVersion: "1", contentHash: HASH, class: "between_run_ruleset", regenerationRequired: false }, ...(mode === "flow" ? { flowColliderSettings: defaultFlowColliderSettings } : { boxingColliderSettings: defaultBoxingColliderSettings }) });
  const clock = (ms, playing, ended = false) => ({ contextTimeSeconds: ms / 1000, positionSeconds: ms / 1000, playing, ...(ended ? { progress: 1 } : {}) });
  const inputFor = (evidence) => ({ sourceIdentity: "src-a", calibration: { calibrationId: "cal-g", readiness: "countdown" }, tracking: { gameplayPaused: false, freshCalibrationRequired: false }, countdownFrozen: false, latestEvidence: evidence, straightQualifications: [] });
  c.advance({ timestampMs: 0, clock: clock(0, false), input: inputFor(null) });
  c.requestStart(0, { schema: "aerobeat/gameplay_session_start", version: 1, purpose: "play", ...(xr ? { input: "xr" } : {}) });
  for (const ts of [1, 2, 3]) c.advance({ timestampMs: ts, clock: clock(0, false) });
  assert.equal(c.getSnapshot().session.state, "playing", `${name}: playing`);
  const saberScale = xr ? 1 / (1 - 0.12) / 0.4 / 0.75 : 1;
  const scale = mode === "flow" ? saberScale : xr ? 0.75 : 1;
  const flowBase = xr ? axisAngle(0, 1, 0, 90) : axisAngle(0, 0, 1, 90);
  const endMs = durationMs + 1500;
  let wallOffset = 0, evidenceIndex = 0, last = null;
  const frame = (songMs, ended) => {
    const wall = songMs + wallOffset, i = evidenceIndex += 1;
    const hands = {};
    for (const hand of /** @type {const} */ (["left", "right"])) {
      const [sx, sy, z] = tracks[hand](songMs);
      const tilt = 28 * Math.sin(songMs / 170 + (hand === "left" ? 0 : 1.3)), roll = 15 * Math.sin(songMs / 230);
      const orientation = mode === "flow" ? unit(mul(mul(flowBase, axisAngle(1, 0, 0, tilt)), axisAngle(0, 0, 1, roll))) : xr ? unit(axisAngle(0, 1, 0, tilt)) : { x: 0, y: 0, z: 0, w: 1 };
      hands[hand] = { sx, sy, z: xr ? Math.max(-4, Math.min(4, z)) : 0, orientation };
    }
    // The head drifts across the lanes so some walls are touched and others cleared.
    const anchors = [anchor("nose", "cal-g", wall, 1.5 + 2 * Math.sin(songMs / 1900), 2), anchor("left_wrist", "cal-g", wall, hands.left.sx, hands.left.sy), anchor("right_wrist", "cal-g", wall, hands.right.sx, hands.right.sy)];
    const evidence = i % 89 === 40 ? last : { schema: "aerobeat/gameplay_evidence_snapshot", version: 1, calibrationId: "cal-g", measuredSourceFrameId: `src-a:frame:${i}`, measurementTimestampMs: wall, provenance: "measured", activeBoxingActions: [], anchors, entries: [] };
    const fresh = evidence !== last; last = evidence;
    const equipmentPoses = ["left_wrist", "right_wrist"].map((role) => { const w = (fresh ? anchors : evidence.anchors).find((a) => a.anchor === role), h = hands[role === "left_wrist" ? "left" : "right"]; return { role, mode, anchor: { x: w.x * 4 - 0.5, y: 2.5 - w.y * 3, z: h.z }, scale, orientation: h.orientation, geometryIdentity: mode === "flow" ? "aerobeat/saber_capsule_v1" : "aerobeat/glove_obb_v1", configIdentity: CONFIG_IDENTITY }; });
    step(() => c.advance({ timestampMs: wall, clock: clock(songMs, !ended, ended), input: inputFor(evidence), equipmentPoses }));
  };
  let interrupted = false;
  for (let songMs = 10; songMs < endMs; songMs += frameMs) {
    if (interrupt && !interrupted && songMs > durationMs / 2) {
      interrupted = true;
      const at = songMs + wallOffset;
      c.pause(at); c.resume(at + 1);
      for (const k of [2, 3, 4, 5]) step(() => c.advance({ timestampMs: at + k, clock: clock(songMs - frameMs, false) }));
      c.seekAndPlay(songMs + 700); songMs += 700; wallOffset += 10; last = null;
    }
    frame(songMs, false);
  }
  frame(endMs + frameMs, true);
  after?.(c);
  return c;
}

const rounds = Number(process.argv[3] ?? 12);
if (rounds === 0) {
  for (const [seed, input, frameMs] of [[11, "xr", 1000 / 90], [7, "xr", 1000 / 72], [23, "xr", 17], [31, "camera", 33]]) {
    const hash = createHash("sha256");
    let frames = 0;
    run({ name: "bench", mode: "flow", input, seed, frameMs, durationMs: 60000, interrupt: seed === 23 }, (tick) => { hash.update(JSON.stringify(tick())); frames += 1; });
    console.log(`seed ${seed} ${input}: ${frames} snapshots sha256 ${hash.digest("hex")}`);
  }
}
const results = [];
for (let round = 0; round < rounds; round += 1) {
  let total = 0, frames = 0, judged = "";
  run({ name: "bench", mode: "flow", input: "xr", seed: 11, frameMs: 1000 / 90, durationMs: 60000 }, (tick) => { const start = process.hrtime.bigint(); tick(); total += Number(process.hrtime.bigint() - start) / 1e6; frames += 1; }, (c) => { judged = JSON.stringify([c.getJudgements().length, c.getScorePartitions().map((p) => p.score)]); });
  results.push(total / frames);
  if (round === rounds - 1) console.log(`frames ${frames}, judgements/score ${judged}`);
}
if (rounds > 2) {
const measured = results.slice(2).sort((a, b) => a - b);
console.log(`ms per advance: median ${measured[measured.length >> 1].toFixed(4)} min ${measured[0].toFixed(4)} (${measured.length} rounds after 2 warm-up)`);
}
