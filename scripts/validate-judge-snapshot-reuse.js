// @ts-check
// aerobeat-web-assembly-t4ia3: the per-note near-miss reuse and the reused snapshot records are exact.
// Oracle for the judge: the same call sequence on an unfrozen twin of each note. An unfrozen note
// never reuses a near scan; the older contact-free segment memo behaves the same for both.
import assert from "node:assert/strict";
import { createResolvedEquipmentPose } from "@aerobeat/web-contracts";
import { pushPoseHistory, sweptSaberContactsFlowTarget } from "../src/equipment-pose-collision.js";

const IDENTITY = Object.freeze({ schema: "aerobeat/equipment_config_identity", version: 1, algorithm: "sha256", value: "b".repeat(64) });
function random(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pose = (x, y, z = 0, degrees = 90) => createResolvedEquipmentPose({ role: "left_wrist", mode: "flow", anchor: { x, y, z }, scale: 1, orientation: { x: 0, y: Math.sin(degrees * Math.PI / 360), z: 0, w: Math.cos(degrees * Math.PI / 360) }, geometryIdentity: "aerobeat/saber_capsule_v1", configIdentity: IDENTITY });
const volume = { scale: 1.2, depthForward: 1, depthBackward: 1, depthBackwardAthleteFacing: false };
const WINDOW = 180;
/** @type {WeakMap<object, object>} */ const twins = new WeakMap();
let checks = 0, nears = 0, settledNears = 0;
function check(event, history, solid3d, afterWindowMs, label) {
  const actual = sweptSaberContactsFlowTarget(event, history, WINDOW, volume, afterWindowMs, undefined, undefined, undefined, solid3d);
  let twin = twins.get(event); if (!twin) { twin = { ...event }; twins.set(event, twin); }
  const expected = sweptSaberContactsFlowTarget(twin, history, WINDOW, volume, afterWindowMs, undefined, undefined, undefined, solid3d);
  assert.deepEqual(actual, expected, label);
  checks += 1;
  if (expected && "nearMiss" in expected) { nears += 1; if (history[history.length - 1].t > event.centerTimestampMs + WINDOW * 0.25) settledNears += 1; }
  return actual;
}

// Randomized histories: 72-120 Hz frames, stalls, late (out-of-order) frames, republished
// timestamps with a new pose, dropped hands (history reset) and bounded trimming.
for (let seed = 1; seed <= 150; seed += 1) {
  const rnd = random(seed), solid3d = seed % 3 !== 0;
  const notes = Array.from({ length: 24 }, (_, i) => Object.freeze({ eventId: `n${i}`, type: "note", centerTimestampMs: 200 + i * 90, hand: "left", placement: [0, 1, 2, 4, 5, 6, 9, 10][Math.floor(rnd() * 8)] }));
  let history = /** @type {ReturnType<typeof pushPoseHistory>} */ (Object.freeze([]));
  let t = 0, x = 1.5, y = 1;
  const trim = seed % 5 === 0 ? 250 : 1400;
  while (t < 2600) {
    t += rnd() < 0.04 ? 100 + rnd() * 500 : 8 + rnd() * 6; // stall or frame
    x = Math.max(-1, Math.min(4, x + (rnd() - 0.5) * 0.7)); y = Math.max(-1, Math.min(3, y + (rnd() - 0.5) * 0.7));
    const roll = rnd();
    const at = roll < 0.06 ? Math.max(0, t - rnd() * 300) : roll < 0.09 && history.length ? history[Math.floor(rnd() * history.length)].t : t;
    history = pushPoseHistory(history, roll > 0.995 ? null : pose(x + (at !== t ? rnd() * 2 - 1 : 0), y, rnd() * 0.4 - 0.2, 90 + rnd() * 40 - 20), at, trim);
    if (!history.length) continue;
    for (const note of notes) {
      if (t < note.centerTimestampMs - WINDOW - 100 || t > note.centerTimestampMs + 1200) continue;
      check(note, history, solid3d, note.centerTimestampMs + 1000, `seed ${seed} ${note.eventId} at ${t}`);
    }
  }
}
assert.ok(nears > 500 && settledNears > 200, `near misses exercised (${nears}, settled ${settledNears})`);

// Late frame and stall: a settled "no near miss" (and then a settled near miss) must change when a
// pose arrives inside or beside the sub-window.
{
  const event = Object.freeze({ eventId: "late", type: "note", centerTimestampMs: 1000, hand: "left", placement: 5 });
  const far = () => pose(-3, -3), on = () => pose(1, 1.9);
  let history = /** @type {ReturnType<typeof pushPoseHistory>} */ (Object.freeze([]));
  for (let t = 800; t <= 1200; t += 40) history = pushPoseHistory(history, far(), t, 1400);
  assert.equal(check(event, history, true, 2000, "settled far"), null);
  assert.equal(check(event, history, true, 2000, "settled far, reused"), null);
  const late = pushPoseHistory(history, on(), 990, 1400);
  check(event, late, true, 2000, "late frame inside the sub-window");
  const replaced = pushPoseHistory(history, on(), 960, 1400);
  check(event, replaced, true, 2000, "republished time with a new pose");
  for (const t of [900, 930, 1050, 1060, 1100]) check(event, pushPoseHistory(history, on(), t, 1400), true, 2000, `late frame at ${t}`);
  check(event, pushPoseHistory(history, on(), 3000, 1400), true, 2000, "stall past the deadline");
  // Stall that jumps the whole sub-window: interpolation across the gap, then a late frame inside it.
  let gap = /** @type {ReturnType<typeof pushPoseHistory>} */ (Object.freeze([]));
  for (const t of [700, 800, 1400, 1440]) gap = pushPoseHistory(gap, far(), t, 1400);
  check(event, gap, true, 2000, "gap"); check(event, gap, true, 2000, "gap reused");
  check(event, pushPoseHistory(gap, on(), 1010, 1400), true, 2000, "late frame inside a gap");
}

// A different rule set or volume never reuses the other's answer: find still poses whose settled
// answer differs between the two, then ask for both in turn about the same note and history.
{
  const event = Object.freeze({ eventId: "keys", type: "note", centerTimestampMs: 1000, hand: "left", placement: 5 });
  const still = (x, y) => { let history = /** @type {ReturnType<typeof pushPoseHistory>} */ (Object.freeze([])); for (let t = 800; t <= 1200; t += 40) history = pushPoseHistory(history, pose(x, y), t, 1400); return history; };
  const ask = (history, solid3d, used) => sweptSaberContactsFlowTarget({ ...event }, history, WINDOW, used, 2000, undefined, undefined, undefined, solid3d);
  const off = { ...volume, scale: 0 };
  for (const [label, first, second] of [["rule set", [false, volume], [true, volume]], ["volume", [true, volume], [true, off]]]) {
    let found = null;
    for (let x = -2; x <= 4 && !found; x += 0.1) for (let y = -1; y <= 3 && !found; y += 0.1) { const history = still(x, y); const near = ask(history, ...first), other = ask(history, ...second); if (near && "nearMiss" in near && (other === null || "nearMiss" in other) && JSON.stringify(near) !== JSON.stringify(other)) found = history; }
    assert.ok(found, `${label}: a distinguishing pose exists`);
    const note = Object.freeze({ ...event });
    for (const [solid3d, used] of [first, second, first]) assert.deepEqual(sweptSaberContactsFlowTarget(note, found, WINDOW, used, 2000, undefined, undefined, undefined, solid3d), ask(found, solid3d, used), `${label} change is not reused`);
  }
}

// Unchanged snapshot records keep their identity; changed ones are rebuilt (contents are covered by
// validate-snapshot-on-change.js and the frame-work golden).
{
  const { createAeroGameplaySessionCoordinator } = await import("../src/index.js");
  const hash = { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: "d".repeat(64) };
  const selectedVariant = { variantId: "v", chartId: "c", mode: "flow", rulesetId: "flow_colliders_v1", recipeId: null, modifierIds: [], ranked: false, localOnly: true, mapHash: hash, scoreIdentityHash: hash, provenance: { baseVariantId: "v" } };
  const c = createAeroGameplaySessionCoordinator({ sessionId: "reuse", countdownStepMs: 1 });
  c.configureContent({ packageId: "p", selectedVariant, resolvedEvents: [] });
  const clock = (ms) => ({ contextTimeSeconds: ms / 1000, positionSeconds: ms / 1000, playing: false });
  c.advance({ timestampMs: 1, clock: clock(0) });
  const first = c.getSnapshot();
  c.advance({ timestampMs: 2, clock: clock(0) });
  const second = c.getSnapshot();
  assert.notEqual(second, first);
  for (const key of ["safety", "selectedVariant", "hazardContact", "saberWristHistory", "scorePartitions"]) assert.equal(second[key], first[key], `${key} reused`);
  c.configureContent({ packageId: "p2", selectedVariant: { ...selectedVariant, variantId: "w" }, resolvedEvents: [] });
  assert.equal(c.getSnapshot().selectedVariant.variantId, "w", "a new variant is republished");
  c.destroy();
}
console.log(`Judge and snapshot reuse validation passed (${checks} judge comparisons, ${nears} near misses, ${settledNears} settled).`);
