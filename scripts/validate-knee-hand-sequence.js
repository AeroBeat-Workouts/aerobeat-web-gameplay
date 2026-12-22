// @ts-check
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { advanceKneeHandSequence, createKneeHandSequenceConfig, createKneeHandSequenceState, getKneeHandSequenceView } from "../src/knee-hand-sequence.js";

// Arbitrary synthetic test values, NOT video measurements or device-tuned defaults.
const config = createKneeHandSequenceConfig({
  hands: ["left", "right"],
  trails: { left: [{ x: 0, y: 2 }, { x: 0, y: 1 }, { x: 0, y: 0 }], right: [{ x: 1, y: 2 }, { x: 1, y: 1 }, { x: 1, y: 0 }] },
  phases: { prepareStartMs: 0, holdStartMs: 200, descentStartMs: 400, contactMs: 800, recoveryEndMs: 1000 },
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
  const cases = [[-1, "inactive", 0, false], [0, "prepare", 0, true], [200, "hold", 0, true], [400, "descent", 0, true], [600, "descent", 0.5, true], [800, "recovery", 1, true], [1000, "complete", 1, false]];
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

test("a measured grab counts from ring arrival until the slam starts, but never later", () => {
  assert.ok(Object.isFrozen(config.phases));
  assert.throws(() => createKneeHandSequenceConfig({ ...config, holdDurationMs: 201 }), TypeError);
  const early = step(createKneeHandSequenceState(), -50);
  assert.equal(early.holdSinceMs, null);
  const partial = step(step(early, 0), 100, 1.9375);
  const gripping = getKneeHandSequenceView(config, partial, 100).hands.left;
  assert.deepEqual(gripping.actualPosition, { x: 0, y: 1.9375 });
  assert.equal(gripping.actualProgress, 0);
  const ready = getKneeHandSequenceView(config, step(partial, 200, 1.9375), 200).hands.left;
  assert.deepEqual(ready.actualPosition, gripping.actualPosition);
  assert.equal(ready.actualProgress, 0);
  const delayed = frame(200); delayed.timestampMs += 50; delayed.timelinePositionMs += 50;
  assert.equal(advanceKneeHandSequence(config, partial, delayed).phase, "wait");
  // Following the rings: taking hold after they arrive still completes the grip.
  assert.equal(step(step(step(createKneeHandSequenceState(), 200), 300), 399).phase, "hold");
  assert.equal(step(step(step(createKneeHandSequenceState(), 199), 299), 399).phase, "wait");
  const late = step(step(step(createKneeHandSequenceState(), 250), 350), 400);
  assert.equal(late.phase, "failed"); assert.equal(late.reason, "hold_incomplete");
  assert.equal(step(createKneeHandSequenceState(), 250).phase, "hold");
  assert.equal(step(step(waiting(), 310, 1), 320).phase, "hold", "letting go before the slam restarts the hold");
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

test("frozen measured XY and matching projection follow small reversals without changing judge credit", () => {
  const s = step(waiting(), 400, 1.5);
  const f = frame(500, 1.5625);
  f.input.latestEvidence.anchors[0].x += 1 / 64;
  const moved = advanceKneeHandSequence(config, s, f);
  f.input.latestEvidence.anchors[0].x = 1;
  const hand = getKneeHandSequenceView(config, moved, 800).hands.left;
  assert.ok(Object.isFrozen(moved.positions) && Object.isFrozen(hand.actualPosition));
  assert.deepEqual(hand.actualPosition, { x: .0625, y: 1.5625 });
  assert.equal(hand.actualProgress, .21875);
  assert.equal(moved.progress.left, .25);
  assert.equal(moved.contactTimeMs, null);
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
    const view = getKneeHandSequenceView(config, reset, 600);
    assert.equal(view.contactTimeMs, null, kind);
    assert.equal(view.hands.left.actualPosition, null, kind);
    assert.equal(view.hands.left.actualProgress, null, kind);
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
  const view = getKneeHandSequenceView(config, recovered, 900);
  assert.equal(view.contactTimeMs, 800);
  assert.deepEqual(view.hands.left.actualPosition, { x: 0, y: 0 });
  assert.equal(view.hands.left.actualProgress, 1);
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

// Synthetic clock-boundary cases; these do not represent installed/device proof.
function stationaryFrame(measurementMs, songMs, y = 2) {
  const f = frame(measurementMs, y);
  f.timelinePositionMs = songMs;
  return f;
}

test("fresh stationary-song samples bank no additional hold duration", () => {
  let s = step(createKneeHandSequenceState(), 0);
  for (const measurementMs of [10, 50, 100, 150, 200, 250, 300]) {
    s = advanceKneeHandSequence(config, s, stationaryFrame(measurementMs, 0));
    assert.equal(s.phase, "hold"); assert.equal(s.holdSinceMs, 0);
    assert.equal(s.lastSongTimeMs, 0); assert.equal(s.lastMeasurementMs, measurementMs);
    assert.equal(s.lastFrameId, `f${measurementMs}`);
    assert.equal(s.terminalContact, false);
  }
  s = advanceKneeHandSequence(config, s, stationaryFrame(350, 100));
  assert.equal(s.phase, "hold");
  s = advanceKneeHandSequence(config, s, stationaryFrame(400, 200));
  assert.equal(s.phase, "wait", "only actual elapsed song time completes the hold");
});

test("fresh stationary descent samples validate geometry without banking progress or terminal contact", () => {
  let s = step(waiting(), 400, 1.5);
  const progress = s.progress;
  for (const [measurementMs, y] of [[410, 1.2], [420, 1]]) {
    s = advanceKneeHandSequence(config, s, stationaryFrame(measurementMs, 400, y));
    assert.equal(s.phase, "descent"); assert.equal(s.reason, null);
    assert.deepEqual(s.progress, progress); assert.equal(s.terminalContact, false);
    assert.equal(s.lastFrameId, `f${measurementMs}`); assert.equal(s.lastMeasurementMs, measurementMs);
  }
  s = step(s, 450, 1); assert.deepEqual(s.progress, { left: .5, right: .5 });
  s = step(s, 550, .5); s = step(s, 650, .5); s = step(s, 750, .5);
  const plateau = advanceKneeHandSequence(config, s, stationaryFrame(760, 750, 0));
  assert.equal(plateau.phase, "descent"); assert.deepEqual(plateau.progress, s.progress);
  assert.equal(plateau.contactTimeMs, null); assert.equal(plateau.terminalContact, false);
  const resumed = step(plateau, 800, 0);
  assert.equal(resumed.contactTimeMs, 800); assert.equal(resumed.terminalContact, true);
  assert.equal(step(resumed, 810, 0).terminalContact, false);
});

test("stationary song time still rejects stale/lost/identity/gap/evidence/path violations", () => {
  const s = step(waiting(), 400, 1.5);
  /** @type {Array<[string, string, (f: ReturnType<typeof stationaryFrame>) => void]>} */
  const cases = [
    ["stale", "stale_evidence", f => { f.timestampMs += 51; f.timelinePositionMs += 51; }],
    ["lost", "upper_body_lost", f => { f.upperBodyTracked = false; }],
    ["cancel", "cancelled", f => { f.cancelled = true; }],
    ["source", "identity_changed", f => { f.input.sourceIdentity = "camera2"; }],
    ["calibration", "identity_changed", f => { f.calibrationId = "cal2"; f.input.latestEvidence.calibrationId = "cal2"; for (const a of f.input.latestEvidence.anchors) a.calibrationId = "cal2"; }],
    ["gap", "sample_gap", () => {}],
    ["frozen", "required_hand_absent", f => { f.input.latestEvidence.provenance = "frozen"; }],
    ["absent", "required_hand_absent", f => { f.input.latestEvidence.anchors.pop(); }],
    ["confidence", "required_hand_absent", f => { f.input.latestEvidence.anchors[0].confidence = .4; }],
    ["anchor calibration", "required_hand_absent", f => { f.input.latestEvidence.anchors[0].calibrationId = "other"; }],
    ["outside corridor", "path_departure", f => { f.input.latestEvidence.anchors[0].x += 1; }],
    ["progress shortcut", "path_departure", f => { for (const a of f.input.latestEvidence.anchors) a.y = 2.5 / 3; }],
    ["backtrack", "path_departure", f => { for (const a of f.input.latestEvidence.anchors) a.y = .5 / 3; }]
  ];
  for (const [name, reason, mutate] of cases) {
    const f = stationaryFrame(name === "gap" ? 501 : 410, 400, 1);
    mutate(f);
    const rejected = advanceKneeHandSequence(config, s, f);
    assert.equal(rejected.reason, reason, name);
    assert.deepEqual(rejected.progress, {}, name); assert.equal(rejected.terminalContact, false, name);
  }
  let early = step(waiting(), 400, 1.5);
  early = step(early, 500, 1); early = step(early, 600, .5);
  const terminal = advanceKneeHandSequence(config, early, stationaryFrame(610, 600, 0));
  assert.equal(terminal.reason, "early_terminal"); assert.equal(terminal.terminalContact, false);
  const hold = step(createKneeHandSequenceState(), 0);
  assert.equal(advanceKneeHandSequence(config, hold, stationaryFrame(10, 0, 1)).reason, "early_departure");
});

test("genuinely backward song time and non-increasing measurement time still fail", () => {
  const s = step(waiting(), 400, 1.5);
  for (const [measurementMs, songMs] of [[410, 399], [399, 400], [400, 400]]) {
    const f = stationaryFrame(measurementMs, songMs, 1);
    f.input.latestEvidence.measuredSourceFrameId = `new-frame:${measurementMs}:${songMs}`;
    const rejected = advanceKneeHandSequence(config, s, f);
    assert.equal(rejected.reason, "clock_rollback"); assert.equal(rejected.terminalContact, false);
  }
});

test("exact actual 0635 public trace survives its stationary-song sample and contacts once after resumption", () => {
  // Original controlled-CV observations. Do not repair timestamps, interpolate
  // evidence, or compare corrected post-defect views with the old failed run.
  const fixture = JSON.parse(readFileSync(new URL("../fixtures/knee-clock-plateau-0635.json", import.meta.url), "utf8"));
  assert.equal(fixture.frames.length, 98);
  const original = JSON.stringify(fixture);
  const event = fixture.event;
  const c = createKneeHandSequenceConfig({ ...event.kneeHandSequence, hands: event.hands, phases: event.phases });
  let s = createKneeHandSequenceState(), beforeDefectMatches = 0;
  const contacts = [];
  for (const [index, row] of fixture.frames.entries()) {
    // GP skips a judged sequence entirely. The contact is irreversible and must
    // not be counted again merely because a later publication retains its view.
    if (contacts.length || !row.sequence || row.session.state !== "playing") continue;
    const e = row.input.latestEvidence, previous = s;
    const sameFreshFrame = e?.provenance === "measured" && e.measuredSourceFrameId === s.lastFrameId && e.measurementTimestampMs === s.lastMeasurementMs && e.calibrationId === s.calibrationId && row.input.sourceIdentity === s.sourceIdentity && row.session.timestampMs - e.measurementTimestampMs >= 0 && row.session.timestampMs - e.measurementTimestampMs <= c.freshnessMs;
    if (!sameFreshFrame) s = advanceKneeHandSequence(c, s, {
      timestampMs: row.session.timestampMs, timelinePositionMs: row.session.timelinePositionMs,
      calibrationId: row.session.calibrationId, upperBodyTracked: row.safety.ready, input: row.input
    });
    if (index < 74) {
      // The old capture acquired in READY and rendered snapped positions. Compare
      // its unchanged clock cues and check actual positions against raw evidence.
      const view = getKneeHandSequenceView(c, s, row.session.timelinePositionMs);
      for (const key of ["cuePhase", "expectedProgress", "active"]) assert.equal(view[key], row.sequence.view[key], `actual pre-defect ${key} ${index}`);
      assert.equal(view.contactTimeMs, null);
      for (const hand of c.hands) {
        assert.deepEqual(view.hands[hand].cuePosition, row.sequence.view.hands[hand].cuePosition);
        if (s.holdSinceMs !== null) {
          const wrist = e.anchors.find(a => a.anchor === `${hand}_wrist`);
          assert.deepEqual(view.hands[hand].actualPosition, { x: 4 * wrist.x - .5, y: 2.5 - 3 * wrist.y });
        }
      }
      beforeDefectMatches += 1;
    }
    if (index === 74) {
      assert(Math.abs(row.session.timelinePositionMs - 3242.666666666667) < .001);
      assert(Math.abs(e.measurementTimestampMs - previous.lastMeasurementMs - 7.1) < .001);
      assert.equal(row.session.timestampMs - e.measurementTimestampMs, 0);
      assert.equal(s.lastSongTimeMs, previous.lastSongTimeMs);
      assert.equal(s.phase, "descent"); assert.equal(s.reason, null);
      assert.deepEqual(s.progress, previous.progress); assert.equal(s.terminalContact, false);
      assert.equal(s.lastFrameId, e.measuredSourceFrameId);
    }
    assert.notEqual(s.phase, "failed", `actual frame ${index}: ${s.reason}`);
    if (s.terminalContact && !sameFreshFrame) contacts.push(s.contactTimeMs);
  }
  assert(beforeDefectMatches > 60);
  assert.equal(contacts.length, 1);
  assert(Math.abs(contacts[0] - 3360) < 1, `actual resumed contact ${contacts[0]}`);
  assert.equal(JSON.stringify(fixture), original, "actual source observations/times must remain unchanged");
});
