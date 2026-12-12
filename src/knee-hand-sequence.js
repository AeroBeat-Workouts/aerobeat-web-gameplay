// @ts-check

/** @typedef {{x:number,y:number}} Point */
/** @typedef {"left"|"right"} Hand */
/** @typedef {{hands:Hand[],trails:Partial<Record<Hand,Point[]>>,phases:{prepareStartMs:number,holdStartMs:number,descentStartMs:number,contactMs:number,recoveryEndMs:number},holdDurationMs:number,contactToleranceMs:number,freshnessMs:number,maxSampleGapMs:number,minimumConfidence:number,acquisitionRadius:number,pathRadius:number,terminalRadius:number,maxProgressStep:number,backtrackTolerance:number,terminalProgress:number}} SequenceConfig */
/** @typedef {{phase:string,holdSinceMs:number|null,progress:Partial<Record<Hand,number>>,positions:Partial<Record<Hand,Readonly<Point>>>,lastFrameId:string|null,lastMeasurementMs:number|null,lastSongTimeMs:number|null,sourceIdentity:string|null,calibrationId:string|null,terminalContact:boolean,contactTimeMs:number|null,reason:string|null}} SequenceState */

const distance = (/** @type {Point} */ a, /** @type {Point} */ b) => Math.hypot(a.x - b.x, a.y - b.y);
const finite = (/** @type {unknown} */ value) => typeof value === "number" && Number.isFinite(value);

/** Validate and snapshot authored values once; no video-derived defaults.
 * @param {SequenceConfig} value @returns {Readonly<SequenceConfig>}
 */
export function createKneeHandSequenceConfig(value) {
  const times = [value.phases.prepareStartMs, value.phases.holdStartMs, value.phases.descentStartMs, value.phases.contactMs, value.phases.recoveryEndMs];
  const positive = [value.holdDurationMs, value.freshnessMs, value.maxSampleGapMs, value.acquisitionRadius, value.pathRadius, value.terminalRadius, value.maxProgressStep, value.terminalProgress];
  const nonnegative = [value.contactToleranceMs, value.backtrackTolerance];
  if (!times.every(finite) || times.some((t, i) => i > 0 && t <= times[i - 1]) || !positive.every(n => finite(n) && n > 0) || !nonnegative.every(n => finite(n) && n >= 0) || !finite(value.minimumConfidence) || value.minimumConfidence < 0 || value.minimumConfidence > 1 || value.maxProgressStep > 1 || value.terminalProgress > 1 || value.backtrackTolerance > 1 || value.holdDurationMs > value.phases.holdStartMs - value.phases.prepareStartMs || value.phases.contactMs + value.contactToleranceMs > value.phases.recoveryEndMs) throw new TypeError("Invalid knee hand sequence timing/tolerances");
  if (!Array.isArray(value.hands) || value.hands.length < 1 || value.hands.length > 2 || new Set(value.hands).size !== value.hands.length || value.hands.some(hand => hand !== "left" && hand !== "right")) throw new TypeError("Require both hands or one chosen hand");
  const trails = {};
  for (const hand of value.hands) {
    const points = value.trails[hand];
    if (!Array.isArray(points) || points.length < 2 || points.some(p => !p || !finite(p.x) || !finite(p.y)) || points.some((p, i) => i > 0 && distance(p, points[i - 1]) === 0)) throw new TypeError("Require nondegenerate measured-hand trail geometry");
    const totalLength = points.slice(1).reduce((sum, p, i) => sum + distance(p, points[i]), 0);
    if (!Number.isFinite(totalLength)) throw new TypeError("Require finite trail length");
    trails[hand] = Object.freeze(points.map(p => Object.freeze({ x: p.x, y: p.y })));
  }
  return Object.freeze({ ...value, phases: Object.freeze({ ...value.phases }), hands: Object.freeze([...value.hands]), trails: Object.freeze(trails) });
}

/** @returns {Readonly<SequenceState>} */
export function createKneeHandSequenceState() {
  return freezeState({ phase: "prepare", holdSinceMs: null, progress: {}, positions: Object.freeze({}), lastFrameId: null, lastMeasurementMs: null, lastSongTimeMs: null, sourceIdentity: null, calibrationId: null, terminalContact: false, contactTimeMs: null, reason: null });
}

/** @param {SequenceState} state @returns {Readonly<SequenceState>} */
function freezeState(state) { return Object.freeze({ ...state, progress: Object.freeze({ ...state.progress }) }); }

/** Nearest measured point on the supplied polyline; normalized arc length, not elapsed time.
 * @param {readonly Point[]} trail @param {Point} point
 */
function project(trail, point) {
  const lengths = trail.slice(1).map((p, i) => distance(p, trail[i]));
  const total = lengths.reduce((a, b) => a + b, 0);
  let travelled = 0; let best = { distance: Infinity, progress: 0 };
  for (let i = 0; i < lengths.length; i++) {
    const a = trail[i]; const b = trail[i + 1]; const length = lengths[i];
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / (length * length)));
    const d = distance(point, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
    if (d < best.distance) best = { distance: d, progress: (travelled + t * length) / total };
    travelled += length;
  }
  return best;
}

/** Sample the same normalized arc length used by measured trail projection.
 * @param {readonly Point[]} trail @param {number} progress @returns {Readonly<Point>}
 */
function sampleTrail(trail, progress) {
  const lengths = trail.slice(1).map((p, i) => distance(p, trail[i]));
  let remaining = Math.max(0, Math.min(1, progress)) * lengths.reduce((a, b) => a + b, 0);
  for (let i = 0; i < lengths.length; i++) {
    if (remaining <= lengths[i]) {
      const t = remaining / lengths[i]; const a = trail[i]; const b = trail[i + 1];
      return Object.freeze({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
    remaining -= lengths[i];
  }
  return Object.freeze({ ...trail[trail.length - 1] });
}

/** Private render view: authored-clock cues and measured progress remain distinct.
 * Clock cue moves at constant arc-length speed between descentStartMs and contactMs.
 * This getter never advances judgement, earns hold time or emits terminal contact.
 * @param {Readonly<SequenceConfig>} config @param {Readonly<SequenceState>} state
 * @param {number} timelinePositionMs
 */
export function getKneeHandSequenceView(config, state, timelinePositionMs) {
  if (!finite(timelinePositionMs)) throw new TypeError("Require finite authoritative song time");
  const p = config.phases;
  const expectedProgress = Math.max(0, Math.min(1, (timelinePositionMs - p.descentStartMs) / (p.contactMs - p.descentStartMs)));
  const cuePhase = timelinePositionMs < p.prepareStartMs ? "inactive" : timelinePositionMs < p.holdStartMs ? "prepare" : timelinePositionMs < p.descentStartMs ? "hold" : timelinePositionMs < p.contactMs ? "descent" : timelinePositionMs < p.recoveryEndMs ? "recovery" : "complete";
  const hands = {};
  for (const hand of config.hands) {
    const trail = config.trails[hand]; const actualPosition = state.positions[hand] ?? null;
    // A small permitted reversal moves the wrist, not the judge's high-water mark.
    const actualProgress = actualPosition === null ? null : state.phase === "hold" || state.phase === "wait" ? 0 : project(trail, actualPosition).progress;
    hands[hand] = Object.freeze({ cuePosition: sampleTrail(trail, expectedProgress), actualPosition, actualProgress });
  }
  return Object.freeze({ cuePhase, sequencePhase: state.phase, contactTimeMs: state.contactTimeMs, active: timelinePositionMs >= p.prepareStartMs && timelinePositionMs < p.recoveryEndMs, expectedProgress, hands: Object.freeze(hands) });
}

/** Pure one-event reducer. Caller owns event identity, lifecycle, scoring and publication.
 * Frame uses current body-grid evidence unchanged. Geometry/progress are private judge/render data.
 * @param {Readonly<SequenceConfig>} config @param {Readonly<SequenceState>} state
 * @param {{timestampMs:number,timelinePositionMs:number,calibrationId:string,input:Record<string,unknown>|null,upperBodyTracked:boolean,cancelled?:boolean}} frame
 * @returns {Readonly<SequenceState>}
 */
export function advanceKneeHandSequence(config, state, frame) {
  const next = { ...state, progress: { ...state.progress }, terminalContact: false, reason: null };
  const recoveryPhase = frame.timelinePositionMs >= config.phases.recoveryEndMs ? "complete" : "recovery";
  const reset = (/** @type {string} */ reason) => freezeState({
    ...next, reason, holdSinceMs: null, progress: {},
    positions: state.contactTimeMs !== null ? state.positions : Object.freeze({}),
    phase: state.contactTimeMs !== null ? recoveryPhase : frame.timelinePositionMs < config.phases.holdStartMs ? "prepare" : "failed"
  });
  if (!finite(frame.timestampMs) || !finite(frame.timelinePositionMs)) throw new TypeError("Require finite authoritative clocks");
  if (state.phase === "cancelled" || state.phase === "failed") return freezeState(next);
  if (frame.cancelled) return state.contactTimeMs !== null ? reset("cancelled") : freezeState({ ...next, phase: "cancelled", holdSinceMs: null, progress: {}, positions: Object.freeze({}), reason: "cancelled" });
  if (!frame.upperBodyTracked) return reset("upper_body_lost");
  const input = frame.input;
  const evidence = /** @type {Record<string,unknown>|undefined} */ (input?.latestEvidence);
  if (!evidence || evidence.provenance !== "measured" || typeof input?.sourceIdentity !== "string" || !input.sourceIdentity || typeof evidence.measuredSourceFrameId !== "string" || !evidence.measuredSourceFrameId || evidence.calibrationId !== frame.calibrationId || !finite(evidence.measurementTimestampMs) || !Array.isArray(evidence.anchors)) return reset("required_hand_absent");
  const measurementMs = /** @type {number} */ (evidence.measurementTimestampMs);
  const age = frame.timestampMs - measurementMs;
  if (age < 0 || age > config.freshnessMs) return reset("stale_evidence");
  const songMs = frame.timelinePositionMs - age;
  const points = {};
  for (const hand of config.hands) {
    const anchors = evidence.anchors.filter(a => a?.anchor === `${hand}_wrist`);
    const anchor = anchors[0];
    if (anchors.length !== 1 || anchor.valid !== true || !finite(anchor.confidence) || anchor.confidence < config.minimumConfidence || anchor.confidence > 1 || anchor.calibrationId !== frame.calibrationId || anchor.measurementTimestampMs !== measurementMs || !finite(anchor.x) || !finite(anchor.y)) return reset("required_hand_absent");
    points[hand] = Object.freeze({ x: 4 * anchor.x - 0.5, y: 2.5 - 3 * anchor.y });
  }
  // Contact remains irreversible even if recovery loses input or is cancelled.
  if (state.contactTimeMs !== null) {
    if (state.calibrationId !== frame.calibrationId || state.sourceIdentity !== input.sourceIdentity) return reset("identity_changed");
    return freezeState({ ...next, phase: recoveryPhase });
  }
  const changed = state.calibrationId !== null && (state.calibrationId !== frame.calibrationId || state.sourceIdentity !== input.sourceIdentity);
  if (changed) return freezeState({ ...reset("identity_changed"), calibrationId: frame.calibrationId, sourceIdentity: input.sourceIdentity, lastFrameId: evidence.measuredSourceFrameId, lastMeasurementMs: measurementMs, lastSongTimeMs: songMs });
  if (state.lastFrameId === evidence.measuredSourceFrameId) {
    if (state.lastMeasurementMs !== measurementMs) return reset("frame_reused");
    return freezeState(next); // Render ticks cannot extend a hold or move along a path.
  }
  if (state.lastMeasurementMs !== null && (measurementMs <= state.lastMeasurementMs || songMs < /** @type {number} */ (state.lastSongTimeMs))) return reset("clock_rollback");
  const stationarySongTime = songMs === state.lastSongTimeMs;
  Object.assign(next, { lastFrameId: evidence.measuredSourceFrameId, lastMeasurementMs: measurementMs, lastSongTimeMs: songMs, calibrationId: frame.calibrationId, sourceIdentity: input.sourceIdentity });
  if (state.lastMeasurementMs !== null && (measurementMs - state.lastMeasurementMs > config.maxSampleGapMs || songMs - /** @type {number} */ (state.lastSongTimeMs) > config.maxSampleGapMs)) return reset("sample_gap");
  if (songMs < config.phases.prepareStartMs) return freezeState(next);
  if (songMs > config.phases.contactMs + config.contactToleranceMs) return reset("contact_expired");
  // READY is for keeping a measured grip, not earning one. Use capture time,
  // so a fresh frame measured at the deadline may arrive after it.
  if (songMs > config.phases.holdStartMs && state.phase !== "wait" && state.phase !== "descent") return reset("hold_incomplete");
  next.positions = Object.freeze(points);
  const atStart = config.hands.every(hand => distance(points[hand], config.trails[hand][0]) <= config.acquisitionRadius);
  if (songMs < config.phases.descentStartMs) {
    if (!atStart) return reset("early_departure");
    next.holdSinceMs ??= songMs;
    next.phase = songMs - next.holdSinceMs >= config.holdDurationMs ? "wait" : "hold";
    if (songMs === config.phases.holdStartMs && next.phase !== "wait") return reset("hold_incomplete");
    return freezeState(next);
  }
  next.phase = "descent";
  for (const hand of config.hands) {
    const trail = config.trails[hand]; const measured = project(trail, points[hand]);
    const previous = state.progress[hand] ?? 0;
    if (measured.distance > config.pathRadius || measured.progress - previous > config.maxProgressStep || previous - measured.progress > config.backtrackTolerance) return reset("path_departure");
    next.progress[hand] = Math.max(previous, measured.progress);
  }
  const terminal = config.hands.every(hand => next.progress[hand] >= config.terminalProgress && distance(points[hand], config.trails[hand].at(-1)) <= config.terminalRadius);
  if (terminal && songMs < config.phases.contactMs - config.contactToleranceMs) return reset("early_terminal");
  // Fresh samples can share an audio-clock position. Validate them without extra credit.
  if (stationarySongTime) return freezeState({ ...next, progress: { ...state.progress } });
  if (terminal) Object.assign(next, { phase: "recovery", terminalContact: true, contactTimeMs: songMs });
  return freezeState(next);
}
