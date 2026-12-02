// @ts-check
/**
 * Chart seam rule (athlete-score plan section 3, revised after slice 0).
 * Synthetic edge cases: wall across the boundary, notes on the downbeat, the
 * Boxing same-hand rule, no valid T, bombs counted as notes, the splice itself.
 */
import assert from "node:assert/strict";
import { chartSeamGridToleranceMs, chartSeamRules, findChartSeam, spliceChartEvents } from "../src/index.js";

const BPM = 120; // 500 ms per beat
const timing = Object.freeze({ bpm: BPM });
const ms = (/** @type {number} */ beat) => (beat * 60000) / BPM;
let seq = 0;
/** @param {number} beat @param {string} type @param {Record<string, unknown>} [extra] */
const ev = (beat, type, extra = {}) => Object.freeze({ eventId: `e${++seq}`, chartId: "c", centerTimestampMs: ms(beat), type, ...extra });
/** @param {number} beat @param {number} endBeat @param {string} type */
const span = (beat, endBeat, type) => ev(beat, type, { intervalEndTimestampMs: ms(endBeat) });
/** Content-runtime shape: type only on authoredBeat. @param {number} beat @param {string} type */
const authored = (beat, type) => Object.freeze({ eventId: `a${++seq}`, chartId: "c2", centerTimestampMs: ms(beat), authoredBeat: Object.freeze({ type, start: beat, eventId: `a${seq}` }) });

assert.equal(chartSeamRules.flowGapMs, 250);
assert.equal(chartSeamRules.boxingGapMs, 250);
assert.equal(chartSeamRules.boxingSameHandGapMs, 400);
assert.equal(chartSeamRules.boxingVrGapMs, 200);
assert.equal(chartSeamRules.slideBeats, 8);

// 1. Clean boundary: old notes end well before, new notes start well after.
{
  const seam = findChartSeam({ oldEvents: [ev(30, "note"), ev(31, "note")], newEvents: [ev(33, "note")], timing, boundaryBeat: 32, mode: "flow" });
  assert.ok(seam);
  assert.equal(seam.beat, 32);
  assert.equal(seam.slideBeats, 0);
  assert.equal(seam.timeMs, ms(32));
  assert.equal(seam.switchAtMs, ms(32) - chartSeamGridToleranceMs);
}

// 2. Notes on the downbeat: a new-chart note exactly on T is "at or after T" and
//    a 250 ms gap from the last old note is enough (exact threshold passes).
{
  const seam = findChartSeam({ oldEvents: [ev(31.5, "note")], newEvents: [ev(32, "note")], timing, boundaryBeat: 32, mode: "flow" });
  assert.equal(seam?.beat, 32, "new note on the downbeat, last old note 250 ms earlier: seam at the boundary");
  // Old chart also has a downbeat note: it belongs after T, so it is dropped, not a blocker.
  const both = findChartSeam({ oldEvents: [ev(31.5, "note"), ev(32, "note")], newEvents: [ev(32, "note")], timing, boundaryBeat: 32, mode: "flow" });
  assert.equal(both?.beat, 32);
  // Dense charts on every half beat (250 ms apart) still pass at the boundary.
  const dense = (/** @type {number} */ a, /** @type {number} */ b) => Array.from({ length: (b - a) * 2 }, (_, i) => ev(a + i / 2, "note"));
  assert.equal(findChartSeam({ oldEvents: dense(24, 40), newEvents: dense(24, 40), timing, boundaryBeat: 32, mode: "flow" })?.beat, 32);
  // Quarter-beat streams (125 ms) in both charts block the whole slide: no T.
  const quarter = (/** @type {number} */ a, /** @type {number} */ b) => Array.from({ length: (b - a) * 4 }, (_, i) => ev(a + i / 4, "note"));
  assert.equal(findChartSeam({ oldEvents: quarter(24, 48), newEvents: quarter(24, 48), timing, boundaryBeat: 32, mode: "flow" }), null, "no valid T within 8 beats");
}

// 3. Gap smaller than 250 ms across T slides T to the next half beat that passes.
{
  const oldEvents = [ev(31.75, "note"), ev(32.25, "note")];
  const newEvents = [ev(32, "note"), ev(32.75, "note"), ev(33.5, "note")];
  const seam = findChartSeam({ oldEvents, newEvents, timing, boundaryBeat: 32, mode: "flow" });
  // T=32: last old 31.75, first new 32 -> 125 ms: fail. T=32.5: last old 32.25, first new 32.75 -> 250 ms: pass.
  assert.equal(seam?.beat, 32.5);
  assert.equal(seam?.slideBeats, 0.5);
}

// 4. Bombs count as notes in the gap rule (Flow).
{
  const seam = findChartSeam({ oldEvents: [ev(31.9, "bomb")], newEvents: [ev(32, "note"), ev(34, "note")], timing, boundaryBeat: 32, mode: "flow" });
  assert.equal(seam?.beat, 32.5, "a bomb 50 ms before T blocks like a note; T slides");
  const bombSweep = findChartSeam({ oldEvents: [ev(31, "note")], newEvents: [ev(32.05, "bomb"), ev(33, "note")], timing, boundaryBeat: 32, mode: "flow" });
  assert.equal(bombSweep?.beat, 32, "an off-grid new bomb after T is part of the new stream");
}

// 5. A wall (or arc / chain) of either chart across the boundary blocks until it ends.
{
  const oldEvents = [span(28, 34, "obstacle"), ev(30, "note")];
  const newEvents = [ev(36, "note")];
  const seam = findChartSeam({ oldEvents, newEvents, timing, boundaryBeat: 32, mode: "flow" });
  assert.equal(seam?.beat, 34, "old-chart wall ending at beat 34: first T is its end");
  const arc = findChartSeam({ oldEvents: [ev(30, "note")], newEvents: [span(31, 33.5, "arc"), ev(34, "note")], timing, boundaryBeat: 32, mode: "flow" });
  assert.equal(arc?.beat, 33.5, "new-chart arc across T blocks too");
  const chain = findChartSeam({ oldEvents: [span(31.5, 32.5, "burst")], newEvents: [ev(34, "note")], timing, boundaryBeat: 32, mode: "flow" });
  assert.equal(chain?.beat, 32.5);
  const longWall = findChartSeam({ oldEvents: [span(20, 41, "obstacle")], newEvents: [ev(42, "note")], timing, boundaryBeat: 32, mode: "flow" });
  assert.equal(longWall, null, "a 21-beat wall across the whole slide: no T");
  const wallStartingAtT = findChartSeam({ oldEvents: [ev(30, "note")], newEvents: [span(32, 36, "obstacle")], timing, boundaryBeat: 32, mode: "flow" });
  assert.equal(wallStartingAtT?.beat, 32, "a new wall that starts on T does not cross it");
}

// 6. Boxing (0.1.1): 250 ms gap like the converter's chart floor; punches/guards/knees are points, squats/weaves are spans.
{
  const pass250 = findChartSeam({ oldEvents: [ev(31.5, "straight_left")], newEvents: [ev(32, "straight_right")], timing, boundaryBeat: 32, mode: "boxing" });
  assert.equal(pass250?.beat, 32, "250 ms between opposite hands is enough for Boxing");
  const tooShort = findChartSeam({ oldEvents: [ev(31.75, "straight_left")], newEvents: [ev(32, "straight_right"), ev(34, "straight_left")], timing, boundaryBeat: 32, mode: "boxing" });
  assert.equal(tooShort?.beat, 32.5, "125 ms is too short for Boxing; T slides");
  // 0.1.1 (m5ix.25): the VR chart's 200 ms floor; 200 ms passes in VR but not for the 250 ms webcam chart.
  const at200 = { oldEvents: [ev(31.6, "straight_left")], newEvents: [ev(32, "straight_right"), ev(34, "straight_left")], timing, boundaryBeat: 32, mode: /** @type {const} */ ("boxing") };
  assert.equal(findChartSeam({ ...at200, gapMs: chartSeamRules.boxingVrGapMs })?.beat, 32, "200 ms is enough for the VR chart");
  assert.equal(findChartSeam(at200)?.beat, 32.5, "200 ms is too short for the webcam chart");
  const ok = findChartSeam({ oldEvents: [ev(31, "hook_left")], newEvents: [ev(32, "hook_right")], timing, boundaryBeat: 32, mode: "boxing" });
  assert.equal(ok?.beat, 32);
  const squat = findChartSeam({ oldEvents: [span(31, 33, "squat")], newEvents: [ev(34, "guard")], timing, boundaryBeat: 32, mode: "boxing" });
  assert.equal(squat?.beat, 33, "a squat across T blocks the Boxing seam");
  const knee = findChartSeam({ oldEvents: [ev(31.75, "knee_left")], newEvents: [ev(32, "straight_right"), ev(34, "straight_left")], timing, boundaryBeat: 32, mode: "boxing" });
  assert.equal(knee?.beat, 32.5, "a knee 125 ms before a new punch on T is a point; T slides");
}

// 7. Boxing same-hand rule (gap override isolates it from the stream gap).
{
  const base = { timing, boundaryBeat: 32, mode: /** @type {const} */ ("boxing"), gapMs: 0 };
  const same = findChartSeam({ ...base, oldEvents: [ev(31.75, "straight_left")], newEvents: [ev(32, "hook_left"), ev(36, "hook_left")] });
  assert.equal(same?.beat, 32.5, "same hand 125 ms apart fails; the new left punch at 32 is dropped by sliding");
  const other = findChartSeam({ ...base, oldEvents: [ev(31.75, "straight_left")], newEvents: [ev(32, "hook_right")] });
  assert.equal(other?.beat, 32, "different hands are fine");
  const guard = findChartSeam({ ...base, oldEvents: [ev(31.75, "straight_right")], newEvents: [ev(32, "guard"), ev(36, "guard")] });
  assert.equal(guard?.beat, 32.5, "a guard uses both hands");
}

// 8. Content-runtime shape (type on authoredBeat) and notBeforeMs.
{
  const seam = findChartSeam({ oldEvents: [authored(30, "note")], newEvents: [authored(31.9, "note"), authored(33, "note")], timing, boundaryBeat: 32, mode: "flow" });
  assert.equal(seam?.beat, 32);
  const later = findChartSeam({ oldEvents: [], newEvents: [], timing, boundaryBeat: 32, mode: "flow", notBeforeMs: ms(35) });
  assert.equal(later?.beat, 35.5, "candidates whose cut is before notBeforeMs are skipped");
  const offset = findChartSeam({ oldEvents: [], newEvents: [], timing: { bpm: BPM, offsetMs: 100 }, boundaryBeat: 32, mode: "flow" });
  assert.equal(offset?.timeMs, 100 + ms(32));
  assert.throws(() => findChartSeam({ oldEvents: [], newEvents: [], timing: { bpm: 0 }, boundaryBeat: 32, mode: "flow" }), RangeError);
}

// 9. Splice: no lost or duplicated events, colliding IDs renamed.
{
  const oldEvents = [ev(30, "note"), ev(31.5, "note"), ev(32, "note"), ev(33, "note")];
  const shared = Object.freeze({ eventId: "boxing-x", chartId: "hard", centerTimestampMs: ms(33), type: "note", authoredBeat: Object.freeze({ eventId: "boxing-x", type: "note" }) });
  const keptShared = Object.freeze({ eventId: "boxing-x", chartId: "easy", centerTimestampMs: ms(29), type: "note" });
  const newEvents = [ev(31, "note"), ev(32, "note"), shared];
  const switchAtMs = ms(32) - chartSeamGridToleranceMs;
  const spliced = spliceChartEvents([keptShared, ...oldEvents], newEvents, switchAtMs);
  assert.deepEqual(spliced.map((e) => e.centerTimestampMs), [ms(29), ms(30), ms(31.5), ms(32), ms(33)]);
  assert.equal(spliced[0], keptShared, "kept events are the same objects");
  assert.equal(spliced[3], newEvents[1], "new events at or after T are the same objects");
  const renamed = spliced[4];
  assert.equal(renamed.eventId, "boxing-x~hard");
  assert.equal(/** @type {Record<string, unknown>} */ (renamed.authoredBeat).eventId, "boxing-x~hard");
  assert.equal(new Set(spliced.map((e) => e.eventId)).size, spliced.length, "IDs unique");
  assert.ok(Object.isFrozen(spliced));
  // Swapping back and forth: the renamed ID is taken too, so a numeric suffix follows.
  const again = spliceChartEvents(spliced, [Object.freeze({ ...shared, centerTimestampMs: ms(40) })], ms(39));
  assert.equal(again.at(-1)?.eventId, "boxing-x~hard~2");
  assert.equal(new Set(again.map((e) => e.eventId)).size, again.length);
}

console.log("Chart seam rule and splice checks passed.");
