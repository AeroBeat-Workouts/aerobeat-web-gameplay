// @ts-check
import assert from "node:assert/strict";
import { test } from "node:test";
import { advanceKneeHandSequence, createKneeHandSequenceConfig, createKneeHandSequenceState, getKneeHandSequenceView } from "../src/knee-hand-sequence.js";

// Arbitrary synthetic test values, NOT video measurements or device-tuned defaults.
const config = createKneeHandSequenceConfig({
  hands: ["left", "right"],
  trails: { left: [{ x: 0, y: 2 }, { x: 0, y: 1 }, { x: 0, y: 0 }], right: [{ x: 1, y: 2 }, { x: 1, y: 1 }, { x: 1, y: 0 }] },
  phases: { prepareStartMs: -100, holdStartMs: 0, descentStartMs: 400, contactMs: 800, recoveryEndMs: 1000 },
  holdDurationMs: 200, contactToleranceMs: 50, freshnessMs: 50, maxSampleGapMs: 100,
  minimumConfidence: 0.5, acquisitionRadius: 0.1, pathRadius: 0.1, terminalRadius: 0.1,
  maxProgressStep: 0.3, backtrackTolerance: 0.05, terminalProgress: 0.95
});

function frame(t, y = 2) {
  return { timestampMs: t, timelinePositionMs: t, calibrationId: "cal1", upperBodyTracked: true,
    input: { sourceIdentity: "camera1", latestEvidence: { provenance: "measured", measuredSourceFrameId: `f${t}`, calibrationId: "cal1", measurementTimestampMs: t,
      anchors: ["left", "right"].map((hand, i) => ({ anchor: `${hand}_wrist`, valid: true, confidence: 1, calibrationId: "cal1", measurementTimestampMs: t, x: (i + 0.5) / 4, y: (2.5 - y) / 3 })) } } };
}
function step(s, t, y = 2, c = config) { return advanceKneeHandSequence(c, s, frame(t, y)); }
function waiting(c = config) {
  let s = createKneeHandSequenceState();
  for (const t of [0, 100, 200, 300]) s = step(s, t, 2, c);
  assert.equal(s.phase, "wait");
  return s;
}
function contact(c = config) {
  let s = waiting(c);
  for (const [t, y] of [[400, 2], [500, 1.5], [600, 1], [700, 0.5], [800, 0]]) s = step(s, t, y, c);
  return s;
}

test("exported helper snapshots config, sustains measured hold, follows trail, contacts once and recovers", () => {
  assert.ok(Object.isFrozen(config.trails.left[0]));
  assert.equal(step(createKneeHandSequenceState(), 0).phase, "hold");
  const s = contact();
  assert.equal(s.phase, "recovery"); assert.equal(s.terminalContact, true); assert.equal(s.contactTimeMs, 800);
  assert.deepEqual(s.progress, { left: 1, right: 1 });
  const again = step(s, 800, 0);
  assert.equal(again.terminalContact, false);
  assert.equal(step(again, 1000, 0).phase, "complete");
  assert.equal(s.terminalContact, true, "reducer did not mutate previous state");
});

test("render getter uses authored phase boundaries, clamped arc length and no invented measured progress", () => {
  const s = createKneeHandSequenceState();
  const cases = [[-101, "inactive", 0, false], [-100, "prepare", 0, true], [0, "hold", 0, true], [400, "descent", 0, true], [600, "descent", 0.5, true], [800, "recovery", 1, true], [1000, "complete", 1, false]];
  for (const [t, phase, progress, active] of cases) {
    const view = getKneeHandSequenceView(config, s, t);
    assert.equal(view.cuePhase, phase); assert.equal(view.expectedProgress, progress); assert.equal(view.active, active);
    assert.equal(view.hands.left.actualPosition, null); assert.equal(view.hands.left.actualProgress, null);
    assert.ok(Object.isFrozen(view.hands.left.cuePosition));
  }
  assert.deepEqual(getKneeHandSequenceView(config, s, 600).hands.left.cuePosition, { x: 0, y: 1 });
  assert.equal(s.phase, "prepare"); assert.equal(s.terminalContact, false);
  assert.throws(() => getKneeHandSequenceView(config, s, NaN), TypeError);
});

test("render cue samples unequal polyline segments by distance, matching measured projection", () => {
  const c = createKneeHandSequenceConfig({ ...config, hands: ["left"], trails: { left: [{ x: 0, y: 2 }, { x: 0, y: 1.5 }, { x: 0, y: 0 }] } });
  const s = step(waiting(c), 400, 1.5, c); // actual measured progress .25, independent of cue clock
  const view = getKneeHandSequenceView(c, s, 600);
  assert.equal(view.expectedProgress, 0.5); assert.deepEqual(view.hands.left.cuePosition, { x: 0, y: 1 });
  assert.equal(view.hands.left.actualProgress, 0.25); assert.deepEqual(view.hands.left.actualPosition, { x: 0, y: 1.5 });
  assert.deepEqual(Object.keys(view.hands), ["left"]); assert.equal(view.sequencePhase, "descent");
  assert.equal(getKneeHandSequenceView(c, s, 800).sequencePhase, "descent", "clock cue cannot award contact");
});

test("planner holdStartMs opens acquisition; preparation cannot bank hold time", () => {
  const c = createKneeHandSequenceConfig({ ...config, phases: { ...config.phases, prepareStartMs: 0, holdStartMs: 100 } });
  assert.ok(Object.isFrozen(c.phases));
  let s = step(createKneeHandSequenceState(), 0, 2, c);
  assert.equal(s.phase, "prepare"); assert.equal(s.holdSinceMs, null);
  s = step(s, 100, 2, c);
  assert.equal(s.phase, "hold"); assert.equal(s.holdSinceMs, 100);
  s = step(s, 200, 2, c); s = step(s, 300, 2, c);
  assert.equal(s.phase, "wait");
});

test("hold cannot be inferred from elapsed render time or first late measurement", () => {
  let s = step(createKneeHandSequenceState(), 0);
  const repeat = frame(0); repeat.timestampMs = 40; repeat.timelinePositionMs = 40;
  s = advanceKneeHandSequence(config, s, repeat);
  assert.equal(s.phase, "hold"); assert.equal(s.holdSinceMs, 0);
  assert.equal(step(s, 400).phase, "failed");
  assert.equal(step(createKneeHandSequenceState(), 400).reason, "hold_incomplete");
});

test("premature release resets sustained hold; no early descent, shortcut or early terminal", () => {
  const s = waiting();
  const released = step(s, 350, 1.5);
  assert.equal(released.reason, "early_departure"); assert.equal(released.holdSinceMs, null);
  assert.equal(step(released, 400, 1.5).phase, "failed");
  assert.equal(step(s, 400, 0).reason, "path_departure");
  let early = step(s, 400, 1.5);
  early = step(early, 450, 1); early = step(early, 500, 0.5); early = step(early, 550, 0);
  assert.equal(early.reason, "early_terminal"); assert.equal(early.terminalContact, false);
});

test("all required hands must follow corridor without excessive reverse progress", () => {
  let s = step(waiting(), 400, 1.5);
  const outside = frame(500, 1); outside.input.latestEvidence.anchors[1].x += 1;
  assert.equal(advanceKneeHandSequence(config, s, outside).reason, "path_departure");
  assert.equal(step(s, 500, 2).reason, "path_departure");
});

test("stale, absent, frozen and invalid measured hands reset progress", () => {
  const s = step(waiting(), 400, 1.5);
  for (const kind of ["stale", "absent", "frozen", "invalid", "confidence", "anchorCalibration"]) {
    const f = frame(500, 1);
    if (kind === "stale") f.timestampMs = 551;
    if (kind === "absent") f.input.latestEvidence.anchors.pop();
    if (kind === "frozen") f.input.latestEvidence.provenance = "frozen";
    if (kind === "invalid") f.input.latestEvidence.anchors[0].valid = false;
    if (kind === "confidence") f.input.latestEvidence.anchors[0].confidence = NaN;
    if (kind === "anchorCalibration") f.input.latestEvidence.anchors[0].calibrationId = "other";
    const reset = advanceKneeHandSequence(config, s, f);
    assert.equal(reset.phase, "failed", kind); assert.deepEqual(reset.progress, {}, kind); assert.equal(reset.terminalContact, false);
  }
});

test("upper-body loss, identity change, cancellation and sample gap cannot bridge progress", () => {
  const s = step(waiting(), 400, 1.5);
  for (const kind of ["loss", "source", "calibration", "cancel", "gap"]) {
    const f = frame(kind === "gap" ? 501 : 500, 1);
    if (kind === "loss") f.upperBodyTracked = false;
    if (kind === "source") f.input.sourceIdentity = "camera2";
    if (kind === "calibration") { f.calibrationId = "cal2"; f.input.latestEvidence.calibrationId = "cal2"; for (const a of f.input.latestEvidence.anchors) a.calibrationId = "cal2"; }
    if (kind === "cancel") f.cancelled = true;
    const reset = advanceKneeHandSequence(config, s, f);
    assert.ok(["failed", "cancelled"].includes(reset.phase), kind); assert.deepEqual(reset.progress, {});
    assert.equal(step(reset, 600, 0).terminalContact, false);
  }
});

test("freshness, gap, hold and contact boundaries are inclusive; delayed evidence uses measured song time", () => {
  let s = waiting();
  const delayed = frame(400); delayed.timestampMs += 50; delayed.timelinePositionMs += 50;
  s = advanceKneeHandSequence(config, s, delayed);
  assert.equal(s.phase, "descent"); assert.equal(s.lastSongTimeMs, 400);
  for (const [t, y] of [[500, 1.5], [600, 1], [700, 0.5], [750, 0]]) s = step(s, t, y);
  assert.equal(s.terminalContact, true); assert.equal(s.contactTimeMs, 750);
});

test("chosen single hand still requires the same hold and full path; seated has no alternate config", () => {
  const single = createKneeHandSequenceConfig({ ...config, hands: ["right"] });
  let s = createKneeHandSequenceState();
  for (const [t, y] of [[0, 2], [100, 2], [200, 2], [300, 2], [400, 2], [500, 1.5], [600, 1], [700, 0.5], [800, 0]]) {
    const f = frame(t, y); f.input.latestEvidence.anchors.shift();
    s = advanceKneeHandSequence(single, s, f);
  }
  assert.equal(s.terminalContact, true); assert.deepEqual(s.progress, { right: 1 });
  assert.equal(step(createKneeHandSequenceState(), 800, 0, single).terminalContact, false);
});

test("loss during recovery clears progress without undoing contact or emitting it twice", () => {
  const s = contact();
  const lost = frame(900, 0); lost.upperBodyTracked = false;
  const recovered = advanceKneeHandSequence(config, s, lost);
  assert.deepEqual(recovered.progress, {}); assert.equal(recovered.phase, "recovery");
  assert.equal(recovered.contactTimeMs, 800); assert.equal(recovered.terminalContact, false);
  assert.equal(step(recovered, 1000, 0).phase, "complete");
});

test("expired, duplicate, rollback and malformed config fail without contact", () => {
  assert.equal(step(waiting(), 851).terminalContact, false);
  let s = step(waiting(), 400, 1.5);
  assert.equal(step(s, 350, 1).reason, "clock_rollback");
  const reused = frame(500, 1); reused.input.latestEvidence.measuredSourceFrameId = "f400";
  assert.equal(advanceKneeHandSequence(config, s, reused).reason, "frame_reused");
  for (const patch of [{ hands: [] }, { hands: ["left", "left"] }, { holdDurationMs: 0 }, { maxProgressStep: 2 }, { phases: { ...config.phases, contactMs: 300 } }, { pathRadius: NaN }, { trails: { left: [{ x: 0, y: 0 }, { x: 0, y: 0 }] } }]) assert.throws(() => createKneeHandSequenceConfig({ ...config, ...patch }), TypeError);
});
