// @ts-check

/**
 * Chart seams: where a song can switch from one difficulty chart to a sibling
 * chart mid-song (athlete-score plan, section 3, revised after slice 0).
 *
 * All difficulty charts of one bsgen song share one tempo and offset, so beat N
 * is the same millisecond in every chart. A switch at time T plays old-chart
 * objects before T and new-chart objects from T on. T starts at a section
 * boundary and may slide forward to any half beat up to 8 beats later. The
 * first T that passes is used:
 *
 * - no wall, arc or chain of either chart crosses T;
 * - the spliced stream (old-chart notes and bombs before T, new-chart ones from
 *   T on) has a gap of at least 250 ms across T (Boxing too since 0.1.1; Boxing
 *   points are punches, guards and knees);
 * - Boxing: the first new punch of a hand is at least 400 ms after the last old
 *   punch of the same hand (a guard uses both hands). These match the converter's
 *   0.1.1 chart floors (content-authoring colliderPunchMinGapMs /
 *   colliderSameHandPunchMinGapMs), so a seam never makes a denser stream than a chart.
 *
 * Pure module: no I/O and no clock. Times are timeline milliseconds, the same
 * `centerTimestampMs` / `intervalEndTimestampMs` the content runtime resolves.
 */

/** @typedef {"flow" | "boxing"} ChartSeamMode */
/**
 * A resolved chart event: `type` either on the event (gameplay shape) or on its
 * `authoredBeat` (content runtime shape). Spans carry `intervalEndTimestampMs`.
 * @typedef {Readonly<{eventId?: unknown, centerTimestampMs: number, intervalEndTimestampMs?: number, type?: unknown, authoredBeat?: unknown}>} ChartSeamEvent
 */
/** @typedef {Readonly<{bpm: number, offsetMs?: number}>} ChartSeamTiming */
/**
 * @typedef {Readonly<{beat: number, slideBeats: number, timeMs: number, switchAtMs: number}>} ChartSeam
 * `beat` / `timeMs` is the grid point T. `switchAtMs` is where the splice cuts:
 * {@link chartSeamGridToleranceMs} before T, so objects on the grid at T
 * (bsgen's per-song grid phase is a few ms) always belong to the new chart.
 */

/** Seam rule constants (plan section 3, measured in slice 0). */
export const chartSeamRules = Object.freeze({
  flowGapMs: 250,
  boxingGapMs: 250,
  /** VR controllers' Boxing chart (boxing_collider_vr_v1) is denser: pass it as `gapMs` for VR seams. */
  boxingVrGapMs: 200,
  boxingSameHandGapMs: 400,
  slideBeats: 8,
  slideStepBeats: 0.5
});

/** Half-width of the grid tolerance around T, larger than bsgen's grid phase (≤ 4.4 ms). */
export const chartSeamGridToleranceMs = 10;

const FLOW_POINTS = new Set(["note", "bomb"]);
const FLOW_SPANS = new Set(["obstacle", "arc", "burst"]);
const BOXING_SPANS = new Set(["squat", "weave_left", "weave_right"]);
/** @type {Readonly<Record<string, readonly ("left" | "right")[]>>} */
const BOXING_HANDS = Object.freeze({
  straight_left: ["left"], straight_right: ["right"],
  hook_left: ["left"], hook_right: ["right"],
  uppercut_left: ["left"], uppercut_right: ["right"],
  guard: ["left", "right"]
});
const BOXING_POINTS = new Set([...Object.keys(BOXING_HANDS), "knee_left", "knee_right"]);
const EPS = 1e-6;

/** @param {ChartSeamEvent} event @returns {string} */
export function chartSeamEventType(event) {
  if (typeof event.type === "string") return event.type;
  const beat = event.authoredBeat;
  if (beat && typeof beat === "object" && typeof (/** @type {Record<string, unknown>} */ (beat)).type === "string") return String((/** @type {Record<string, unknown>} */ (beat)).type);
  return "";
}

/**
 * Split one chart into seam-relevant parts.
 * @param {readonly ChartSeamEvent[]} events @param {ChartSeamMode} mode
 */
function classify(events, mode) {
  /** @type {number[]} */ const points = [];
  /** @type {[number, number][]} */ const spans = [];
  /** @type {{left: number[], right: number[]}} */ const hands = { left: [], right: [] };
  const pointTypes = mode === "flow" ? FLOW_POINTS : BOXING_POINTS;
  const spanTypes = mode === "flow" ? FLOW_SPANS : BOXING_SPANS;
  for (const event of events) {
    const type = chartSeamEventType(event);
    const start = Number(event.centerTimestampMs);
    if (!Number.isFinite(start)) throw new TypeError("chart seam events need a finite centerTimestampMs");
    if (pointTypes.has(type)) points.push(start);
    if (spanTypes.has(type)) {
      const end = Number(event.intervalEndTimestampMs);
      if (Number.isFinite(end) && end > start) spans.push([start, end]);
    }
    if (mode === "boxing") for (const hand of BOXING_HANDS[type] ?? []) hands[hand].push(start);
  }
  const byTime = (/** @type {number} */ a, /** @type {number} */ b) => a - b;
  points.sort(byTime); hands.left.sort(byTime); hands.right.sort(byTime);
  return { points, spans, hands };
}

/** Last value below `cut` in an ascending list. @param {readonly number[]} xs @param {number} cut */
function lastBefore(xs, cut) {
  let lo = 0; let hi = xs.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (xs[mid] < cut) lo = mid + 1; else hi = mid; }
  return lo > 0 ? xs[lo - 1] : Number.NEGATIVE_INFINITY;
}
/** First value at or above `cut` in an ascending list. @param {readonly number[]} xs @param {number} cut */
function firstFrom(xs, cut) {
  let lo = 0; let hi = xs.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (xs[mid] < cut) lo = mid + 1; else hi = mid; }
  return lo < xs.length ? xs[lo] : Number.POSITIVE_INFINITY;
}

/** @param {ChartSeamTiming} timing */
function beatClock(timing) {
  const bpm = Number(timing?.bpm);
  const offsetMs = timing?.offsetMs === undefined ? 0 : Number(timing.offsetMs);
  if (!Number.isFinite(bpm) || bpm <= 0) throw new RangeError("timing.bpm must be finite and positive");
  if (!Number.isFinite(offsetMs)) throw new RangeError("timing.offsetMs must be finite");
  return (/** @type {number} */ beat) => offsetMs + (beat * 60000) / bpm;
}

/**
 * Find the first valid switch point from `boundaryBeat` (inclusive) up to
 * `boundaryBeat + 8` beats, in half-beat steps. Returns null when none passes
 * (the caller waits for the next boundary).
 *
 * @param {{
 *   oldEvents: readonly ChartSeamEvent[],
 *   newEvents: readonly ChartSeamEvent[],
 *   timing: ChartSeamTiming,
 *   boundaryBeat: number,
 *   mode: ChartSeamMode,
 *   notBeforeMs?: number,
 *   gapMs?: number,
 *   sameHandGapMs?: number,
 *   slideBeats?: number
 * }} input `notBeforeMs` skips candidates whose cut is earlier (e.g. now + spawn lead).
 *   `gapMs` / `sameHandGapMs` / `slideBeats` override the rule constants (tests, tuning).
 * @returns {ChartSeam | null}
 */
export function findChartSeam(input) {
  const mode = input.mode;
  if (mode !== "flow" && mode !== "boxing") throw new RangeError("mode must be flow or boxing");
  if (!Number.isFinite(input.boundaryBeat)) throw new RangeError("boundaryBeat must be finite");
  const toMs = beatClock(input.timing);
  const gapMs = input.gapMs ?? (mode === "flow" ? chartSeamRules.flowGapMs : chartSeamRules.boxingGapMs);
  const sameHandGapMs = input.sameHandGapMs ?? chartSeamRules.boxingSameHandGapMs;
  const slide = input.slideBeats ?? chartSeamRules.slideBeats;
  const notBeforeMs = input.notBeforeMs ?? Number.NEGATIVE_INFINITY;
  const oldChart = classify(input.oldEvents, mode);
  const newChart = classify(input.newEvents, mode);
  for (let k = 0; k <= slide + EPS; k += chartSeamRules.slideStepBeats) {
    const beat = input.boundaryBeat + k;
    const timeMs = toMs(beat);
    const switchAtMs = timeMs - chartSeamGridToleranceMs;
    if (switchAtMs < notBeforeMs) continue;
    if (seamPasses(oldChart, newChart, mode, timeMs, gapMs, sameHandGapMs)) return Object.freeze({ beat, slideBeats: k, timeMs, switchAtMs });
  }
  return null;
}

/**
 * @param {ReturnType<typeof classify>} oldChart @param {ReturnType<typeof classify>} newChart
 * @param {ChartSeamMode} mode @param {number} timeMs @param {number} gapMs @param {number} sameHandGapMs
 */
function seamPasses(oldChart, newChart, mode, timeMs, gapMs, sameHandGapMs) {
  const cut = timeMs - chartSeamGridToleranceMs;
  // A span crosses T when it starts before the cut and ends after the grid tolerance.
  const crosses = (/** @type {[number, number]} */ [start, end]) => start < cut && end > timeMs + chartSeamGridToleranceMs;
  if (oldChart.spans.some(crosses) || newChart.spans.some(crosses)) return false;
  const last = lastBefore(oldChart.points, cut);
  const first = firstFrom(newChart.points, cut);
  if (first - last < gapMs - EPS) return false;
  if (mode === "boxing") {
    for (const hand of /** @type {const} */ (["left", "right"])) {
      if (firstFrom(newChart.hands[hand], cut) - lastBefore(oldChart.hands[hand], cut) < sameHandGapMs - EPS) return false;
    }
  }
  return true;
}

/**
 * Splice two charts at `switchAtMs`: old events before it, new events at or
 * after it, ordered by time then event ID. A new event whose ID equals a kept
 * old event's ID (Boxing IDs hash the source note, so siblings can share them)
 * is renamed `${eventId}~${chartId}` with the new event's `chartId` (then
 * `~2`, `~3`, ... if that is taken too, after repeated swaps); its
 * `authoredBeat.eventId`, when present, is renamed with it. The content
 * runtime's live swap applies the same rule, so both sides agree on IDs.
 *
 * @template {ChartSeamEvent} T
 * @param {readonly T[]} oldEvents @param {readonly T[]} newEvents @param {number} switchAtMs
 * @returns {readonly T[]}
 */
export function spliceChartEvents(oldEvents, newEvents, switchAtMs) {
  if (!Number.isFinite(switchAtMs)) throw new RangeError("switchAtMs must be finite");
  const kept = oldEvents.filter((event) => Number(event.centerTimestampMs) < switchAtMs);
  const keptIds = new Set(kept.map((event) => String(event.eventId)));
  const future = newEvents.filter((event) => Number(event.centerTimestampMs) >= switchAtMs);
  const taken = new Set([...keptIds, ...future.map((event) => String(event.eventId))]);
  const incoming = future.map((event) => (keptIds.has(String(event.eventId)) ? renameSplicedEvent(event, taken) : event));
  return Object.freeze([...kept, ...incoming].sort(spliceOrder));
}

/**
 * Rename one incoming event that collides with a kept event ID. `taken` holds
 * every ID already in use; the new ID is added to it.
 * @template {ChartSeamEvent} T @param {T} event @param {Set<string>} taken @returns {T}
 */
export function renameSplicedEvent(event, taken) {
  const record = /** @type {Readonly<Record<string, unknown>>} */ (event);
  const base = `${String(record.eventId)}~${String(record.chartId ?? "chart")}`;
  let eventId = base;
  for (let suffix = 2; taken.has(eventId); suffix += 1) eventId = `${base}~${suffix}`;
  taken.add(eventId);
  const beat = record.authoredBeat;
  const authoredBeat = beat && typeof beat === "object" && Object.hasOwn(beat, "eventId") ? Object.freeze({ ...beat, eventId }) : beat;
  return /** @type {T} */ (Object.freeze({ ...record, eventId, ...(beat === undefined ? {} : { authoredBeat }) }));
}

/** @param {ChartSeamEvent} left @param {ChartSeamEvent} right */
function spliceOrder(left, right) {
  const delta = Number(left.centerTimestampMs) - Number(right.centerTimestampMs);
  if (delta !== 0) return delta;
  const a = String(left.eventId); const b = String(right.eventId);
  return a < b ? -1 : a > b ? 1 : 0;
}
