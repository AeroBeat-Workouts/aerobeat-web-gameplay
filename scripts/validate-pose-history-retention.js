// @ts-check
// Trimmed pose history must be collectable (aerobeat-web-assembly-4fd2b): per-entry caches that
// stored neighbouring entry objects chained every old entry alive and caused long major GC pauses.
import assert from "node:assert/strict";
import { test } from "node:test";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { createResolvedEquipmentPose, equipmentEulerDegreesToQuaternion } from "@aerobeat/web-contracts";
import { pushPoseHistory, resolvePoseAt, sweptGloveObbContactsBoxingTarget, sweptPoseHistoryMarginMs, sweptSaberContactsFlowTarget } from "../src/equipment-pose-collision.js";

setFlagsFromString("--expose-gc");
const gc = /** @type {() => void} */ (runInNewContext("gc"));

const FRAMES = 3000;
const FRAME_MS = 1000 / 72;
const TRIM_MS = 300 * 4 + sweptPoseHistoryMarginMs;
const identity = { schema: "aerobeat/equipment_config_identity", version: 1, algorithm: "sha256", value: "c".repeat(64) };

/** @param {"flow"|"boxing"} mode @param {number} frame */
const poseAt = (mode, frame) => createResolvedEquipmentPose({
  role: "left_wrist", mode, anchor: { x: 6 + Math.sin(frame / 9), y: 1 + Math.cos(frame / 11), z: 0 }, scale: 1,
  orientation: equipmentEulerDegreesToQuaternion({ x: 0, y: 0, z: frame % 45 }),
  geometryIdentity: mode === "flow" ? "aerobeat/saber_capsule_v1" : "aerobeat/glove_obb_v1", configIdentity: identity
});

/**
 * Push real history frame by frame, query it like the judge does, then count the entries still alive.
 * @param {"flow"|"boxing"} mode
 * @param {(history: ReturnType<typeof pushPoseHistory>, timeMs: number, frame: number) => void} query
 */
async function survivors(mode, query) {
  /** @type {ReturnType<typeof pushPoseHistory>} */ let history = Object.freeze([]);
  /** @type {WeakRef<object>[]} */ const entries = [];
  for (let frame = 0; frame < FRAMES; frame += 1) {
    const timeMs = frame * FRAME_MS;
    history = pushPoseHistory(history, poseAt(mode, frame), timeMs, TRIM_MS);
    entries.push(new WeakRef(history[history.length - 1]));
    query(history, timeMs, frame);
  }
  // WeakRef targets stay strongly held until the current job ends.
  for (let pass = 0; pass < 3; pass += 1) { await new Promise((done) => setImmediate(done)); gc(); }
  return { alive: entries.filter((entry) => entry.deref() !== undefined).length, live: history.length, early: entries.slice(0, FRAMES / 2).filter((entry) => entry.deref() !== undefined).length };
}

/** @param {Awaited<ReturnType<typeof survivors>>} result */
function assertOnlyLiveHistory(result) {
  assert.equal(result.early, 0, `early trimmed entries still reachable: ${JSON.stringify(result)}`);
  assert.ok(result.alive <= result.live + 2, `only the live history may survive: ${JSON.stringify(result)}`);
}

test("resolvePoseAt cache does not retain trimmed history", async () => {
  assertOnlyLiveHistory(await survivors("flow", (history, timeMs) => {
    for (const back of [5, 40, 120]) resolvePoseAt(history, timeMs - back);
  }));
});

test("Boxing contact-free memo does not retain trimmed history", async () => {
  // Notes live for the whole song, as chart events do.
  /** @type {object[]} */ const notes = [];
  assertOnlyLiveHistory(await survivors("boxing", (history, timeMs, frame) => {
    if (frame % 15 === 0) notes.push({});
    const index = notes.length - 1;
    const target = { centerTimestampMs: index * 15 * FRAME_MS + 90, x: 1, y: 1 };
    assert.equal(sweptGloveObbContactsBoxingTarget(target, history, 180, {}, null, undefined, notes[index]), null);
  }));
  assert.equal(notes.length, FRAMES / 15);
});

test("Flow contact-free memo does not retain trimmed history", async () => {
  /** @type {{centerTimestampMs:number,placement:number}[]} */ const notes = [];
  assertOnlyLiveHistory(await survivors("flow", (history, timeMs, frame) => {
    if (frame % 15 === 0) notes.push({ centerTimestampMs: timeMs + 90, placement: 5 });
    sweptSaberContactsFlowTarget(notes[notes.length - 1], history, 180, {});
  }));
  assert.equal(notes.length, FRAMES / 15);
});
