// @ts-check
/**
 * Athlete rating model + difficulty controller (plan 2026-12-01-athlete-score.md,
 * sections 1, 2, 4 and 6 "Simulated athletes"; Bead aerobeat-web-assembly-3r8t.2).
 *
 * Unit checks for the pure math, deterministic controller rule checks, then
 * seeded simulated athletes: each note is hit with probability expected(θ, level)
 * plus per-section noise; songs are 3–4 minutes at 120 BPM (one bar = 2 s,
 * one 8-bar section = 16 s) and the controller decides at every 4-bar boundary.
 */
import assert from "node:assert/strict";
import {
  athleteRatingConstants,
  athleteScore,
  blendScore,
  createDifficultyController,
  expectedHitRate,
  guardSongRating,
  inflateIdle,
  newRating,
  sectionResult,
  songSummary,
  targetLevel,
  updateRating
} from "../src/index.js";

const near = (actual, expected, tolerance, message) => assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} not within ${tolerance} of ${expected}`);

// ---------------------------------------------------------------- unit: model
near(expectedHitRate(4, 4), 0.85, 1e-12, "R = D gives 85%");
near(expectedHitRate(5, 4), 0.977, 0.005, "one star below the rating gives about 97%");
near(expectedHitRate(3, 4), 0.434, 0.005, "one star above the rating gives about 43%");
assert.ok(expectedHitRate(7, 6) < 0.98, "even far above ExpertPlus the expected rate stays below 98% at one star");

assert.equal(sectionResult(["great", "great", "great", "great", "great"]), null, "fewer than 6 notes is skipped");
assert.equal(sectionResult(["great", "great", "great", "great", "great", "ignored"]), null, "ignored judgements are not notes");
assert.deepEqual(sectionResult(["great", "good", "almost", "miss", "great", "great", "ignored"]), { notes: 6, s: 4.5 / 6 }, "great 1, good/almost 0.75, miss 0");
assert.deepEqual(sectionResult([{ tier: "great" }, { tier: "great" }, { tier: "great" }, { tier: "great" }, { tier: "bomb" }, { tier: "wall" }]), { notes: 6, s: 4 / 6 }, "bomb and wall contact each count as one miss");
assert.throws(() => sectionResult([/** @type {never} */ ("perfect")]), /unknown judgement tier/u);

assert.deepEqual(newRating(), { R: 2, sigma: 1.5, sections: 0 });
{
  const fresh = newRating();
  const full = updateRating(fresh, { stars: 2, notes: 16, s: 1 }, { sessionMinutes: 1 });
  near(full.R - 2, 0.75 * (1 - 0.85), 1e-12, "new athlete K = 0.75");
  near(full.sigma, 1.5 * 0.98, 1e-12, "sigma shrinks 2% per counted section (plan 7%, tuned by simulation)");
  assert.equal(full.sections, 1);
  const halfNotes = updateRating(fresh, { stars: 2, notes: 8, s: 1 }, { sessionMinutes: 1 });
  near(halfNotes.R - 2, 0.75 * 0.15 * 0.5, 1e-12, "notes factor min(1, notes/16)");
  const late = updateRating(fresh, { stars: 2, notes: 16, s: 1 }, { sessionMinutes: 31 });
  near(late.R - 2, (full.R - 2) / 2, 1e-12, "half K after 30 session minutes");
  const at30 = updateRating(fresh, { stars: 2, notes: 16, s: 1 }, { sessionMinutes: 30 });
  assert.equal(at30.R, full.R, "exactly 30 minutes still uses full K");
  assert.equal(updateRating(fresh, { stars: 2, notes: 5, s: 1 }, { sessionMinutes: 1 }), fresh, "short section leaves rating unchanged");
  assert.equal(updateRating(fresh, null, { sessionMinutes: 1 }), fresh, "null section leaves rating unchanged");
  let settled = fresh;
  for (let index = 0; index < 200; index += 1) settled = updateRating(settled, { stars: 2, notes: 16, s: 0.85 }, { sessionMinutes: 1 });
  assert.equal(settled.sigma, 0.25, "sigma floor 0.25");
  const settledStep = updateRating({ R: 4, sigma: 0.25, sections: 50 }, { stars: 4, notes: 16, s: 1 }, { sessionMinutes: 1 });
  near(settledStep.R - 4, (0.15 + 0.6 * 0.25 / 1.5) * 0.15, 1e-12, "K from sigma at the floor");
  assert.throws(() => updateRating(fresh, { stars: 2, notes: 16, s: 1.2 }, { sessionMinutes: 1 }), /0\.\.1/u);
}
{
  const settled = { R: 4.2, sigma: 0.25, sections: 80 };
  assert.deepEqual(inflateIdle(settled, 13), settled, "under 14 days adds nothing");
  near(inflateIdle(settled, 14).sigma, 0.35, 1e-12, "14 idle days add 0.1");
  near(inflateIdle(settled, 70).sigma, 0.75, 1e-12, "five idle periods add 0.5");
  assert.equal(inflateIdle(settled, 400).sigma, 1, "idle sigma capped at 1.0");
  assert.equal(inflateIdle({ R: 2, sigma: 1.5, sections: 0 }, 400).sigma, 1.5, "idle never lowers a larger sigma");
  assert.equal(inflateIdle(settled, 70).R, 4.2, "idle never changes R");
}
{
  const r = (R) => ({ R, sigma: 0.25, sections: 10 });
  assert.equal(athleteScore(2), 10, "a new athlete shows 10");
  assert.equal(athleteScore(6), 90, "comfortable on ExpertPlus shows 90");
  assert.equal(athleteScore(6.5), 100);
  assert.equal(athleteScore(9), 100, "clamped to 100");
  assert.equal(athleteScore(1), 0, "clamped to 0");
  assert.deepEqual(blendScore({ "flow-webcam": r(4), "boxing-vr": r(6) }, { "flow-webcam": 300, "boxing-vr": 100 }), { blendedR: 4.5, score0to100: 60 }, "weighted by 30-day play time");
  assert.deepEqual(blendScore({ "flow-webcam": r(4), "boxing-vr": r(6) }, { "boxing-vr": 100 }), { blendedR: 6, score0to100: 90 }, "no play in 30 days drops a rating out");
  assert.deepEqual(blendScore({ "flow-webcam": r(4), "boxing-vr": r(6) }, {}, { mostRecentKey: "flow-webcam" }), { blendedR: 4, score0to100: 50 }, "no play at all uses the most recent rating");
  assert.deepEqual(blendScore({}, {}), { blendedR: 2, score0to100: 10 }, "nothing played is a new athlete");
}
assert.deepEqual([1.2, 2, 2.99, 3, 4.5, 5.999, 6, 7.3].map(targetLevel), [2, 2, 2, 3, 4, 5, 6, 6], "target is floor(R) clamped to 2..6");
{
  const summary = songSummary([{ stars: 3, notes: 20, s: 1 }, { stars: 4, notes: 30, s: 0.5 }]);
  near(summary.accuracy, 70, 1e-9, "accuracy = weighted hits / notes served");
  near(summary.avgStars, 3.6, 1e-9, "average stars weighted by notes");
}

// ----------------------------------------------------- unit: controller rules
/** Notes per 4-bar half section at each level (0.5..1.5 notes per beat). */
const NOTES_PER_HALF = /** @type {Record<number, number>} */ ({ 2: 8, 3: 12, 4: 16, 5: 20, 6: 24 });

/**
 * Feed one 4-bar half section with `hits` hits spread as early as possible or
 * a burst of misses at the end, then decide at `bar`.
 * @param {ReturnType<typeof createDifficultyController>} controller
 * @param {number} bar
 * @param {number} hitRate
 * @param {number} startMinutes
 */
function half(controller, bar, hitRate, startMinutes = 0) {
  const notes = NOTES_PER_HALF[controller.getLevel()];
  const hits = Math.round(notes * hitRate);
  // Spread misses evenly so the miss run stays short when the hit rate is high.
  for (let index = 0; index < notes; index += 1) {
    const hit = Math.floor((index + 1) * hits / notes) > Math.floor(index * hits / notes);
    controller.recordJudgement(hit ? "great" : "miss");
  }
  void startMinutes;
  return controller.decide({ bar, songSeconds: bar * 2 });
}

const settledAt = (R) => ({ R, sigma: 0.25, sections: 60 });
{
  // Warm-up: first song of a session starts one step lower.
  assert.equal(createDifficultyController({ rating: settledAt(4.5), sessionMinutesAtStart: 0, firstSongOfSession: true }).getLevel(), 3);
  assert.equal(createDifficultyController({ rating: settledAt(4.5), sessionMinutesAtStart: 4, firstSongOfSession: false }).getLevel(), 4);
  assert.equal(createDifficultyController({ rating: newRating(), sessionMinutesAtStart: 0, firstSongOfSession: true }).getLevel(), 2, "warm-up never below Easy");
  assert.equal(createDifficultyController({ rating: settledAt(7.4), sessionMinutesAtStart: 3, firstSongOfSession: false }).getLevel(), 6, "Expert+ ceiling even for ratings above 6");
}
{
  // Step up needs two good sections early.
  const controller = createDifficultyController({ rating: settledAt(5.5), sessionMinutesAtStart: 2, firstSongOfSession: true });
  assert.equal(controller.getLevel(), 4);
  half(controller, 4, 1); assert.equal(half(controller, 8, 1).level, 4, "one good section does not step up");
  half(controller, 12, 1);
  const up = half(controller, 16, 1);
  assert.equal(up.level, 5, "two good sections step up when the target is above");
  assert.match(up.reason, /^bar 16: up to 5, last two sections 100%, 100%$/u);
}
{
  // Sparse windows pool into full sections, not separate votes for a step up.
  const controller = createDifficultyController({ rating: settledAt(5.5), sessionMinutesAtStart: 2, firstSongOfSession: true });
  for (const bar of [8, 16, 24, 32]) {
    for (let i = 0; i < 3; i += 1) controller.recordJudgement("great");
    const decision = controller.decide({ bar, songSeconds: bar * 2 });
    assert.equal(decision.level, bar === 32 ? 5 : 4);
    assert.equal(controller.getRating().sections, 60 + Math.floor(bar / 16));
  }
  for (let i = 0; i < 5; i += 1) controller.recordJudgement("good");
  controller.decide({ bar: 40, songSeconds: 80 });
  const summary = controller.finishSong(81);
  assert.equal(summary.rating.sections, 62);
  assert.deepEqual(controller.getSnapshot().sections.map(({ notes, counted }) => [notes, counted]), [[6, true], [6, true], [5, false]]);
  near(summary.accuracy, (12 + 5 * 0.75) / 17 * 100, 1e-9, "uncounted tail retains its weight");
}
{
  // Fast down still fires before six notes; closing that pool must not step twice.
  const controller = createDifficultyController({ rating: settledAt(4.2), sessionMinutesAtStart: 2, firstSongOfSession: false });
  for (let i = 0; i < 5; i += 1) controller.recordJudgement("miss");
  assert.equal(controller.decide({ bar: 8, songSeconds: 16 }).level, 3);
  controller.recordJudgement("miss");
  assert.equal(controller.decide({ bar: 16, songSeconds: 32 }).level, 3);
  const [pooled] = controller.getSnapshot().sections;
  assert.equal(pooled.longestMissRun, 6);
  assert.equal(pooled.singleLevel, null);
  assert.equal(pooled.stars, (5 * 4 + 3) / 6);
}
{
  // Step up blocked by a combo break longer than 3 misses.
  const controller = createDifficultyController({ rating: settledAt(5.5), sessionMinutesAtStart: 2, firstSongOfSession: true });
  half(controller, 4, 1); half(controller, 8, 1);
  for (let index = 0; index < 12; index += 1) controller.recordJudgement("great");
  for (let index = 0; index < 4; index += 1) controller.recordJudgement("miss");
  controller.decide({ bar: 12, songSeconds: 24 });
  assert.ok(controller.getSnapshot().sections.length === 1);
  const blocked = half(controller, 16, 1);
  assert.equal(blocked.level, 4, "a 4-miss run (section still 87.5%) blocks the step-up");
}
{
  // After 20 minutes step-ups need three good sections.
  const controller = createDifficultyController({ rating: settledAt(5.5), sessionMinutesAtStart: 22, firstSongOfSession: true });
  half(controller, 4, 1); half(controller, 8, 1); half(controller, 12, 1);
  assert.equal(half(controller, 16, 1).level, 4, "two good sections are not enough after 20 minutes");
  half(controller, 20, 1);
  assert.equal(half(controller, 24, 1).level, 5, "three good sections step up after 20 minutes");
}
{
  // Step-ups stop for the song when the last 3 sections average 10 points below session best.
  const controller = createDifficultyController({ rating: settledAt(5.5), sessionMinutesAtStart: 22, firstSongOfSession: true, sessionBestByLevel: { 4: 1 } });
  for (let bar = 4; bar <= 24; bar += 4) half(controller, bar, 0.875);
  assert.equal(controller.getLevel(), 4);
  assert.equal(controller.getSnapshot().stepUpsStopped, true, "88% average vs 100% session best stops step-ups");
  assert.match(controller.getSnapshot().decisions.at(-1) ?? "", /step-ups stopped for this song/u);
  for (let bar = 28; bar <= 48; bar += 4) half(controller, bar, 1);
  assert.equal(controller.getLevel(), 4, "no step-up for the rest of the song");
}
{
  // Normal (20–30 min) step down: one bad section, one step; then 2 sections of settling.
  const controller = createDifficultyController({ rating: settledAt(4.2), sessionMinutesAtStart: 24, firstSongOfSession: false });
  half(controller, 4, 0.6);
  assert.equal(controller.getLevel(), 4, "no 4-bar trigger outside the early session");
  const down = half(controller, 8, 0.6);
  assert.equal(down.level, 3);
  assert.match(down.reason, /^bar 8: down to 3, last section 63%$/u);
}
{
  // Settling: no step up for 2 sections after a step down.
  const controller = createDifficultyController({ rating: settledAt(4.2), sessionMinutesAtStart: 10, firstSongOfSession: false });
  half(controller, 4, 0.75); half(controller, 8, 0.6);
  assert.equal(controller.getLevel(), 3);
  const boosted = createDifficultyController({ rating: settledAt(5.5), sessionMinutesAtStart: 10, firstSongOfSession: false });
  half(boosted, 4, 0.75); half(boosted, 8, 0.6);
  assert.equal(boosted.getLevel(), 4, "step down from 5 to 4");
  half(boosted, 12, 1); half(boosted, 16, 1);
  assert.equal(boosted.getLevel(), 4, "one section after a step down: settling");
  half(boosted, 20, 1);
  assert.equal(half(boosted, 24, 1).level, 5, "after 2 settling sections two good sections step up again");
}
{
  // Early fast trigger: 5 of last 10 notes missed steps down at the 4-bar boundary.
  const controller = createDifficultyController({ rating: settledAt(4.2), sessionMinutesAtStart: 5, firstSongOfSession: false });
  for (let index = 0; index < 6; index += 1) controller.recordJudgement("great");
  for (let index = 0; index < 10; index += 1) controller.recordJudgement(index % 2 === 0 ? "miss" : "great");
  const fast = controller.decide({ bar: 4, songSeconds: 8 });
  assert.equal(fast.level, 3);
  assert.match(fast.reason, /^bar 4: down to 3, 5 of last 10 notes missed \(early session\)$/u);
  // A second bad section in a row early in the session steps again at once.
  half(controller, 8, 0.4);
  assert.equal(controller.getLevel(), 3, "the section that already stepped at 4 bars does not step twice");
  half(controller, 12, 0.6);
  const second = half(controller, 16, 0.6);
  assert.equal(second.level, 2);
  assert.match(second.reason, /second bad section in a row \(early session\)/u);
  half(controller, 20, 0);
  assert.equal(half(controller, 24, 0).level, 2, "Easy is the floor");
}
{
  // Late (>30 min): one bad section holds; two bad sections at the same level step down.
  const controller = createDifficultyController({ rating: settledAt(4.2), sessionMinutesAtStart: 35, firstSongOfSession: false });
  half(controller, 4, 0.3);
  assert.equal(controller.getLevel(), 4, "no 4-bar trigger late in the session");
  const hold = half(controller, 8, 0.3);
  assert.equal(hold.level, 4);
  assert.match(hold.reason, /late session needs two/u);
  half(controller, 12, 0.3);
  assert.equal(half(controller, 16, 0.3).level, 3, "second bad section in a row steps down late");
}
{
  // Accuracy / avgStars across a switch; uncounted tiny sections still count as served.
  const controller = createDifficultyController({ rating: settledAt(5.5), sessionMinutesAtStart: 2, firstSongOfSession: true });
  for (let bar = 4; bar <= 16; bar += 4) half(controller, bar, 1);
  assert.equal(controller.getLevel(), 5);
  half(controller, 20, 0.75); half(controller, 24, 0.75);
  for (let index = 0; index < 3; index += 1) controller.recordJudgement("great");
  const summary = controller.finishSong(50);
  near(summary.accuracy, (64 + 30 + 3) / (64 + 40 + 3) * 100, 1e-9, "accuracy over all served notes");
  near(summary.avgStars, (64 * 4 + 43 * 5) / 107, 1e-9, "average stars weighted by notes");
  assert.throws(() => controller.decide({ bar: 28, songSeconds: 56 }), /finished/u);
}
{
  // xi5c0: a settled athlete playing near-perfectly is promoted even though the
  // rating (still below the next whole star) does not yet target the next chart.
  for (const [R, from] of [[4.6, 4], [5.6, 5]]) {
    const early = createDifficultyController({ rating: settledAt(R), sessionMinutesAtStart: 4, firstSongOfSession: false });
    assert.equal(early.getLevel(), from);
    for (let bar = 4; bar <= 12; bar += 4) half(early, bar, 1);
    const up = half(early, 16, 1);
    assert.equal(up.level, from + 1, `R ${R}: two 100% sections at ${from} step up to ${from + 1} early in a session`);
    assert.match(up.reason, /up to \d, last two sections 100%, 100%$/u);
    assert.ok(early.getRating().R < from + 1, "the rating alone would still target the current chart");
    const later = createDifficultyController({ rating: settledAt(R), sessionMinutesAtStart: 25, firstSongOfSession: false });
    for (let bar = 4; bar <= 20; bar += 4) half(later, bar, 1);
    assert.equal(later.getLevel(), from, "after 20 minutes two near-perfect sections are not enough");
    assert.equal(half(later, 24, 1).level, from + 1, `R ${R}: three near-perfect sections step up to ${from + 1} after 20 minutes`);
  }
  // Good-but-not-near-perfect play keeps the rating's own target.
  const steady = createDifficultyController({ rating: settledAt(4.6), sessionMinutesAtStart: 4, firstSongOfSession: false });
  for (let bar = 4; bar <= 32; bar += 4) half(steady, bar, 0.9);
  assert.equal(steady.getLevel(), 4, "90% sections hold at the rating's target");
  // ExpertPlus stays the ceiling.
  const top = createDifficultyController({ rating: settledAt(6.6), sessionMinutesAtStart: 4, firstSongOfSession: false });
  for (let bar = 4; bar <= 32; bar += 4) half(top, bar, 1);
  assert.equal(top.getLevel(), 6, "no step above ExpertPlus");
}
assert.throws(() => createDifficultyController({ rating: newRating(), sessionMinutesAtStart: 0, firstSongOfSession: true }).decide({ bar: 6, songSeconds: 12 }), /multiple of 4/u);

// -------------------------------------------------------- simulated athletes
/** @param {number} seed */
function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** @param {() => number} random */
function gaussian(random) {
  return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}

const SECTION_NOISE = 0.03;
const SONGS_PER_SESSION = 5;

/**
 * Simulate one song. `thetaAt(minutes)` gives the true skill at session minute.
 * @param {{ rating: import("../src/athlete-rating.js").AthleteRating, sessionMinutes: number, first: boolean, random: () => number, thetaAt: (minutes: number) => number, songSeconds: number, best?: Record<number, number>, onBoundary?: (bar: number, minutes: number, level: number) => void }} options
 */
function playSong(options) {
  const controller = createDifficultyController({ rating: options.rating, sessionMinutesAtStart: options.sessionMinutes, firstSongOfSession: options.first, sessionBestByLevel: options.best });
  const startLevel = controller.getLevel();
  let switches = 0;
  const bars = Math.floor(options.songSeconds / 2);
  let noise = 0;
  for (let bar = 4; bar <= bars; bar += 4) {
    if (bar % 8 === 4) noise = gaussian(options.random) * SECTION_NOISE;
    const level = controller.getLevel();
    const minutes = options.sessionMinutes + (bar - 4) * 2 / 60;
    const p = Math.min(1, Math.max(0, expectedHitRate(options.thetaAt(minutes), level) + noise));
    for (let index = 0; index < NOTES_PER_HALF[level]; index += 1) controller.recordJudgement(options.random() < p ? "great" : "miss");
    const decision = controller.decide({ bar, songSeconds: bar * 2 });
    if (decision.level !== level) switches += 1;
    options.onBoundary?.(bar, options.sessionMinutes + bar * 2 / 60, decision.level);
  }
  const result = controller.finishSong(options.songSeconds);
  const snapshot = controller.getSnapshot();
  return { rating: result.rating, switches, startLevel, endLevel: controller.getLevel(), accuracy: result.accuracy, avgStars: result.avgStars, best: { ...snapshot.sessionBestByLevel } };
}

/**
 * Play `songs` songs from `rating`, five per session.
 * @param {{ seed: number, songs: number, rating?: import("../src/athlete-rating.js").AthleteRating, theta: (song: number, minutes: number) => number }} options
 */
function career(options) {
  const random = mulberry32(options.seed);
  let rating = options.rating ?? newRating();
  /** @type {{ R: number, switches: number, startLevel: number, endLevel: number }[]} */
  const log = [];
  let sessionMinutes = 0;
  /** @type {Record<number, number>} */
  let best = {};
  for (let song = 0; song < options.songs; song += 1) {
    const first = song % SONGS_PER_SESSION === 0;
    if (first) { sessionMinutes = 0; best = {}; }
    const songSeconds = 180 + Math.floor(random() * 61);
    const played = playSong({ rating, sessionMinutes, first, random, thetaAt: (minutes) => options.theta(song, minutes), songSeconds, best });
    rating = played.rating;
    best = played.best;
    sessionMinutes += songSeconds / 60 + 0.5;
    log.push({ R: rating.R, switches: played.switches, startLevel: played.startLevel, endLevel: played.endLevel });
  }
  return log;
}

/** First song count after which every later song-end rating stays within ±0.3 of θ. */
function convergenceSongs(log, theta) {
  let last = -1;
  log.forEach((entry, index) => { if (Math.abs(entry.R - theta) > 0.3) last = index; });
  return last + 1;
}

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
/** @type {Record<string, unknown>} */
const report = {};
for (const theta of [2.5, 4.0, 5.8]) {
  const songsToConverge = [];
  const steadySwitches = [];
  const finalR = [];
  for (const seed of SEEDS) {
    const log = career({ seed: seed * 1000 + theta * 10, songs: 40, theta: () => theta });
    songsToConverge.push(convergenceSongs(log, theta));
    const steady = log.slice(10);
    steadySwitches.push(steady.reduce((sum, entry) => sum + entry.switches, 0) / steady.length);
    finalR.push(log.at(-1)?.R ?? 0);
  }
  const worst = Math.max(...songsToConverge);
  const switchesPerSong = steadySwitches.reduce((sum, value) => sum + value, 0) / steadySwitches.length;
  report[`theta ${theta}`] = { songsToConverge, worst, steadySwitchesPerSong: Number(switchesPerSong.toFixed(2)), finalR: finalR.map((value) => Number(value.toFixed(2))) };
  assert.ok(worst <= 6, `θ=${theta} converges to ±0.3 within 6 songs on every seed (worst ${worst}: ${songsToConverge.join(",")})`);
  assert.ok(switchesPerSong <= 3, `θ=${theta} steady state ≤3 switches per song (${switchesPerSong})`);
}

{
  // Sudden drop of 1.5 stars mid-session (minute 8 → 18 of a session), then recovery.
  const theta = 4.5;
  const random = mulberry32(4242);
  let rating = newRating();
  let sessionMinutes = 0;
  for (let song = 0; song < 20; song += 1) {
    const first = song % SONGS_PER_SESSION === 0;
    if (first) sessionMinutes = 0;
    rating = playSong({ rating, sessionMinutes, first, random, thetaAt: () => theta, songSeconds: 210 }).rating;
    sessionMinutes += 4;
  }
  near(rating.R, theta, 0.3, "fatigue test starts converged");
  const before = rating.R;
  // New session; second song (minute 4) drops at its section starting bar 24 (song second 48).
  rating = playSong({ rating, sessionMinutes: 0, first: true, random, thetaAt: () => theta, songSeconds: 210 }).rating;
  const dropMinute = 4 + 48 / 60;
  /** @type {{ bar: number, level: number }[]} */
  const boundaries = [];
  const dropped = playSong({ rating, sessionMinutes: 4, first: false, random, thetaAt: (minutes) => minutes >= dropMinute - 1e-9 && minutes < 15 ? theta - 1.5 : theta, songSeconds: 210, onBoundary: (bar, _minutes, level) => boundaries.push({ bar, level }) });
  const levelBefore = boundaries.find((entry) => entry.bar === 24)?.level ?? 0;
  const firstDown = boundaries.find((entry) => entry.bar > 24 && entry.level < levelBefore);
  assert.ok(firstDown && firstDown.bar <= 32, `drop steps down within one boundary (at bar ${firstDown?.bar})`);
  rating = dropped.rating;
  let minutes = 7.5;
  let low = rating.R;
  for (let song = 0; song < 2; song += 1) {
    rating = playSong({ rating, sessionMinutes: minutes, first: false, random, thetaAt: (at) => at < 15 ? theta - 1.5 : theta, songSeconds: 210 }).rating;
    minutes += 3.5;
    low = Math.min(low, rating.R);
  }
  assert.ok(low < before - 0.5, `rating drops while skill is down (${before.toFixed(2)} → ${low.toFixed(2)})`);
  let recoveredAfter = -1;
  for (let song = 0; song < 15; song += 1) {
    const first = song % SONGS_PER_SESSION === 0;
    if (first) minutes = 0;
    rating = playSong({ rating, sessionMinutes: minutes, first, random, thetaAt: () => theta, songSeconds: 210 }).rating;
    minutes += 3.5;
    if (recoveredAfter < 0 && Math.abs(rating.R - theta) <= 0.3) recoveredAfter = song + 1;
  }
  assert.ok(recoveredAfter > 0 && Math.abs(rating.R - theta) <= 0.3, `rating recovers once skill recovers (${rating.R.toFixed(2)})`);
  report["drop 1.5"] = { before: Number(before.toFixed(2)), stepDownBar: firstDown?.bar, dropBar: 24, low: Number(low.toFixed(2)), recoveredAfterSongs: recoveredAfter, final: Number(rating.R.toFixed(2)) };
}

{
  // Asymmetric fatigue: the same 32-bar burst (hit rate 45%) at minute 5 vs minute 35.
  const burst = (sessionMinutes) => {
    const controller = createDifficultyController({ rating: settledAt(4.5), sessionMinutesAtStart: sessionMinutes, firstSongOfSession: false });
    const start = controller.getRating().R;
    /** @type {{ bar: number, level: number }[]} */
    const steps = [];
    for (let bar = 4; bar <= 32; bar += 4) {
      const level = controller.getLevel();
      for (let index = 0; index < NOTES_PER_HALF[level]; index += 1) controller.recordJudgement(index % 20 < 9 ? "great" : "miss");
      const decision = controller.decide({ bar, songSeconds: bar * 2 });
      if (decision.level < level) steps.push({ bar, level: decision.level });
    }
    return { steps, cost: start - controller.getRating().R };
  };
  const early = burst(5);
  const late = burst(35);
  assert.equal(early.steps[0]?.bar, 4, "minute 5: steps down at the first 4-bar boundary");
  assert.equal(late.steps[0]?.bar, 16, "minute 35: steps down only after two bad sections");
  const ratio = late.cost / early.cost;
  assert.ok(ratio >= 0.4 && ratio <= 0.6, `minute-35 burst costs about half the rating (${late.cost.toFixed(3)} vs ${early.cost.toFixed(3)}, ratio ${ratio.toFixed(2)})`);
  report["asymmetric fatigue"] = { earlySteps: early.steps, lateSteps: late.steps, earlyCost: Number(early.cost.toFixed(3)), lateCost: Number(late.cost.toFixed(3)), ratio: Number(ratio.toFixed(2)) };
}

{
  // θ = 7: settles at ExpertPlus; rating rises slowly, bounded near θ (97% ceiling at one star).
  const finals = [];
  const levels = [];
  for (const seed of SEEDS) {
    const log = career({ seed: 7000 + seed, songs: 40, theta: () => 7 });
    finals.push(log.at(-1)?.R ?? 0);
    levels.push(...log.slice(10).map((entry) => entry.endLevel));
    assert.ok(Math.max(...log.map((entry) => entry.R)) < 7.5, "rating never runs away past θ + 0.5");
  }
  assert.ok(levels.every((level) => level === 6), "θ=7 settles at ExpertPlus");
  report["theta 7"] = { finalR: finals.map((value) => Number(value.toFixed(2))), level: 6 };
}

// ---------------------------------------------------------------- bfbg.49 guards
{
  // A real athlete fell to R −0.25 after near-zero test songs on Easy: R now never drops below Easy.
  let r = newRating();
  for (let i = 0; i < 60; i++) r = updateRating(r, { stars: 2, notes: 16, s: 0 }, { sessionMinutes: 1 });
  assert.equal(r.R, athleteRatingConstants.ratingFloor, "sixty zero sections stop at Easy (2), never below");
  assert.equal(athleteScore(r.R), 10, "the floor shows as 10, never 0");
  // A song under 25% weighted hits leaves the rating exactly as it started.
  const start = Object.freeze({ R: 5.5, sigma: 0.25, sections: 400 });
  const zeroes = Array.from({ length: 32 }, () => ({ notes: 16, s: 0.002 }));
  let end = start;
  for (const section of zeroes) end = updateRating(end, { stars: 2, ...section }, { sessionMinutes: 5 });
  assert.ok(end.R < start.R - 1, "unguarded, a fail test costs more than a star");
  assert.equal(guardSongRating(start, end, zeroes), start, "a song under 25% leaves the rating unchanged");
  // At or above 25%, one song lowers R by at most 0.5, with no cap upward.
  const poor = Array.from({ length: 12 }, () => ({ notes: 16, s: 0.3 }));
  let low = start;
  for (const section of poor) low = updateRating(low, { stars: 5, ...section }, { sessionMinutes: 5 });
  near(guardSongRating(start, low, poor).R, start.R - 0.5, 1e-12, "one bad song lowers R by at most half a star");
  assert.equal(guardSongRating(start, low, poor).sections, low.sections, "σ and sections keep the counted sections");
  const up = Object.freeze({ R: 6.4, sigma: 0.25, sections: 412 });
  assert.equal(guardSongRating(start, up, [{ notes: 16, s: 1 }]), up, "no cap upward");
  near(guardSongRating({ R: 2.2, sigma: 1, sections: 3 }, { R: 1.4, sigma: 0.9, sections: 6 }, [{ notes: 16, s: 0.3 }]).R, 2, 1e-12, "the cap never goes below Easy");
  // The controller applies the same guard at finishSong.
  const controller = createDifficultyController({ rating: start, sessionMinutesAtStart: 0, firstSongOfSession: false });
  for (let bar = 8; bar <= 128; bar += 8) {
    for (let i = 0; i < 16; i++) controller.recordJudgement("miss");
    controller.decide({ bar, songSeconds: bar * 2 });
  }
  assert.equal(controller.finishSong(260).rating.R, start.R, "a missed-on-purpose song through the controller leaves R unchanged");
}

assert.equal(athleteRatingConstants.maxLevel, 6);
console.log(JSON.stringify(report));
console.log("Athlete rating model, controller and simulated athletes passed.");
