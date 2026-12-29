// @ts-check

/**
 * Athlete rating model and adaptive difficulty controller.
 *
 * Pure module: no I/O, no wall clock, no randomness. Callers pass song/session
 * time explicitly, so the game and the server can share the same file.
 * Plan: aerobeat-web-assembly/.plans/2026-12-01-athlete-score.md, sections 1, 2 and 4.
 *
 * Ratings and chart difficulties use chart stars (Easy 2 .. ExpertPlus 6).
 */

/** @typedef {2 | 3 | 4 | 5 | 6} AthleteChartLevel */
/** @typedef {"great" | "good" | "almost" | "miss" | "bomb" | "wall" | "ignored"} AthleteJudgementTier */
/** @typedef {AthleteJudgementTier | { readonly tier: AthleteJudgementTier }} AthleteJudgementInput */
/** @typedef {{ readonly notes: number, readonly s: number }} AthleteSectionResult */
/** @typedef {{ readonly stars: number, readonly notes: number, readonly s: number }} AthleteRatedSection */
/** @typedef {{ readonly R: number, readonly sigma: number, readonly sections: number }} AthleteRating */
/** @typedef {"flow-webcam" | "flow-vr" | "boxing-webcam" | "boxing-vr"} AthleteRatingKey */
/** @typedef {Readonly<Partial<Record<AthleteRatingKey, AthleteRating>>>} AthleteRatingSet */
/** @typedef {Readonly<Partial<Record<AthleteRatingKey, number>>>} AthletePlaySeconds */
/** @typedef {{ readonly blendedR: number, readonly score0to100: number }} AthleteBlendedScore */
/** @typedef {Readonly<Partial<Record<AthleteChartLevel, number>>>} AthleteSessionBest */
/** @typedef {{ readonly bar: number, readonly songSeconds: number }} AthleteBoundary */
/** @typedef {{ readonly level: AthleteChartLevel, readonly reason: string }} AthleteDifficultyDecision */
/** @typedef {{ readonly accuracy: number, readonly avgStars: number }} AthleteSongSummary */
/**
 * @typedef {{
 *   readonly stars: number,
 *   readonly notes: number,
 *   readonly s: number,
 *   readonly counted: boolean,
 *   readonly longestMissRun: number,
 *   readonly singleLevel: AthleteChartLevel | null
 * }} AthleteServedSection
 */
/**
 * @typedef {{
 *   readonly level: AthleteChartLevel,
 *   readonly rating: AthleteRating,
 *   readonly stepUpsStopped: boolean,
 *   readonly sessionBestByLevel: AthleteSessionBest,
 *   readonly sections: readonly AthleteServedSection[],
 *   readonly decisions: readonly string[]
 * }} AthleteDifficultySnapshot
 */
/**
 * @typedef {{
 *   recordJudgement: (judgement: AthleteJudgementInput) => void,
 *   decide: (boundary: AthleteBoundary) => AthleteDifficultyDecision,
 *   finishSong: (songSeconds: number) => AthleteSongSummary & { readonly rating: AthleteRating },
 *   getLevel: () => AthleteChartLevel,
 *   getRating: () => AthleteRating,
 *   getSnapshot: () => AthleteDifficultySnapshot
 * }} AthleteDifficultyController
 */

export const athleteRatingConstants = Object.freeze({
  /** "In flow": expected hit rate when the rating equals the chart stars. */
  flowHitRate: 0.85,
  /** Logistic scale in stars per logit. */
  starsPerLogit: 0.5,
  /** Sections with fewer notes are skipped (too noisy). */
  minimumSectionNotes: 6,
  /** Notes for a full-weight update. */
  fullWeightNotes: 16,
  newRating: 2,
  newSigma: 1.5,
  kBase: 0.15,
  kSpan: 0.6,
  /**
   * Fraction of sigma removed by each counted section. The plan says 7%; at about
   * 13 sections per song that settles a new athlete in 2 songs, before the
   * controller has served charts near their skill, so θ ≥ 4 needed 10–35 songs
   * in simulation. 2% settles over about 7 songs (see validate-athlete-rating.js).
   */
  sigmaShrink: 0.02,
  sigmaFloor: 0.25,
  idleDaysPerStep: 14,
  idleSigmaStep: 0.1,
  idleSigmaCap: 1,
  /** Session minutes before which misses mean "too hard" (fast step-down). */
  earlySessionMinutes: 20,
  /** Session minutes after which misses mean "tired" (slow step-down, half K). */
  lateSessionMinutes: 30,
  minLevel: /** @type {AthleteChartLevel} */ (2),
  maxLevel: /** @type {AthleteChartLevel} */ (6),
  goodSection: 0.85,
  badSection: 0.7,
  maxGoodMissRun: 3,
  recentNoteWindow: 10,
  recentMissTrigger: 5,
  settleSections: 2,
  stopBelowSessionBest: 0.1,
  scoreFloorStars: 1.5,
  scoreSpanStars: 5,
  /** bfbg.49: R never falls below Easy (a near-zero test song once drove a real athlete below 0). */
  ratingFloor: 2,
  /** bfbg.49: a song under 25% weighted hits (a deliberate fail test or lost tracking) leaves the rating unchanged. */
  skipSongBelow: 0.25,
  /** bfbg.49: one song can lower R by at most half a star; there is no cap upward. */
  maxSongDrop: 0.5
});

const C = athleteRatingConstants;
const LOGIT_OFFSET = Math.log(C.flowHitRate / (1 - C.flowHitRate));
/** @type {Readonly<Record<AthleteJudgementTier, number | null>>} */
const TIER_WEIGHT = Object.freeze({ great: 1, good: 0.75, almost: 0.75, miss: 0, bomb: 0, wall: 0, ignored: null });
/** @type {readonly AthleteRatingKey[]} */
export const athleteRatingKeys = Object.freeze(["flow-webcam", "flow-vr", "boxing-webcam", "boxing-vr"]);

/**
 * Expected weighted hit rate for an athlete rated `R` on a section of `D` stars.
 * `R = D` gives 85%; one star below gives about 97%, one above about 43%.
 * @param {number} R
 * @param {number} D
 * @returns {number}
 */
export function expectedHitRate(R, D) {
  finite(R, "R");
  finite(D, "D");
  return 1 / (1 + Math.exp((D - R) / C.starsPerLogit - LOGIT_OFFSET));
}

/**
 * Weighted hit rate of one section. Great 1, good/almost 0.75, miss 0; a bomb or
 * wall contact counts as one missed note; `ignored` judgements are skipped.
 * @param {readonly AthleteJudgementInput[]} judgements
 * @returns {AthleteSectionResult | null} null below 6 notes
 */
export function sectionResult(judgements) {
  if (!Array.isArray(judgements)) throw new TypeError("sectionResult requires an array of judgements");
  let notes = 0;
  let weighted = 0;
  for (const judgement of judgements) {
    const weight = tierWeight(judgement);
    if (weight === null) continue;
    notes += 1;
    weighted += weight;
  }
  if (notes < C.minimumSectionNotes) return null;
  return Object.freeze({ notes, s: weighted / notes });
}

/** @returns {AthleteRating} */
export function newRating() {
  return Object.freeze({ R: C.newRating, sigma: C.newSigma, sections: 0 });
}

/**
 * Elo-style update after one counted section:
 * `R += K · (s − expected(R, stars)) · min(1, notes/16)`, `K = 0.15 + 0.6·σ/1.5`,
 * halved after 30 session minutes; σ shrinks 7% per section down to 0.25.
 * R never falls below `ratingFloor` (Easy, 2).
 * @param {AthleteRating} rating
 * @param {AthleteRatedSection | null} section
 * @param {{ readonly sessionMinutes: number }} context
 * @returns {AthleteRating}
 */
export function updateRating(rating, section, context) {
  const current = validRating(rating);
  finite(context?.sessionMinutes, "sessionMinutes");
  if (section === null) return current;
  finite(section.stars, "section.stars");
  finite(section.notes, "section.notes");
  finite(section.s, "section.s");
  if (section.notes < C.minimumSectionNotes) return current;
  if (section.s < 0 || section.s > 1) throw new RangeError("section.s must be within 0..1");
  const lateFactor = context.sessionMinutes > C.lateSessionMinutes ? 0.5 : 1;
  const k = (C.kBase + C.kSpan * current.sigma / C.newSigma) * lateFactor;
  const delta = k * (section.s - expectedHitRate(current.R, section.stars)) * Math.min(1, section.notes / C.fullWeightNotes);
  return Object.freeze({
    R: Math.max(C.ratingFloor, current.R + delta),
    sigma: Math.max(C.sigmaFloor, current.sigma * (1 - C.sigmaShrink)),
    sections: current.sections + 1
  });
}

/**
 * Song-level guards on a finished song's rating (bfbg.49), applied after its sections:
 * a song whose counted sections hit under 25% (note-weighted) leaves the rating exactly as it
 * started; otherwise the song lowers R by at most 0.5 (no cap upward) and never below Easy.
 * The game and the server apply the same rule to the same counted sections.
 * @param {AthleteRating} start rating when the song started (after idle inflation)
 * @param {AthleteRating} end rating after every counted section
 * @param {readonly { readonly notes: number, readonly s: number }[]} sections the song's counted sections
 * @returns {AthleteRating}
 */
export function guardSongRating(start, end, sections) {
  const before = validRating(start), after = validRating(end);
  let notes = 0, weighted = 0;
  for (const section of sections) { notes += section.notes; weighted += section.s * section.notes; }
  if (notes > 0 && weighted / notes < C.skipSongBelow) return before;
  const R = Math.max(C.ratingFloor, before.R + Math.max(after.R - before.R, -C.maxSongDrop));
  return R === after.R ? after : Object.freeze({ ...after, R });
}

/**
 * Every 14 idle days add 0.1 to σ, up to 1.0 (never lowers an already larger σ).
 * @param {AthleteRating} rating
 * @param {number} days
 * @returns {AthleteRating}
 */
export function inflateIdle(rating, days) {
  const current = validRating(rating);
  finite(days, "days");
  if (days < 0) throw new RangeError("days must be nonnegative");
  const steps = Math.floor(days / C.idleDaysPerStep);
  if (steps === 0) return current;
  const sigma = Math.max(current.sigma, Math.min(C.idleSigmaCap, current.sigma + steps * C.idleSigmaStep));
  return Object.freeze({ ...current, sigma });
}

/**
 * Blend the per mode/input ratings by play time in the last 30 days and map to
 * the athlete-facing 0..100 score: `clamp(round((R − 1.5) / 5 × 100), 0, 100)`.
 * With no play in 30 days the `mostRecentKey` rating is used (else a new rating).
 * @param {AthleteRatingSet} ratings
 * @param {AthletePlaySeconds} playSeconds30d
 * @param {{ readonly mostRecentKey?: AthleteRatingKey }} [options]
 * @returns {AthleteBlendedScore}
 */
export function blendScore(ratings, playSeconds30d, options = {}) {
  let weight = 0;
  let sum = 0;
  for (const key of athleteRatingKeys) {
    const rating = ratings[key];
    const seconds = playSeconds30d[key] ?? 0;
    finite(seconds, `playSeconds30d.${key}`);
    if (!rating || seconds <= 0) continue;
    weight += seconds;
    sum += validRating(rating).R * seconds;
  }
  const recent = options.mostRecentKey ? ratings[options.mostRecentKey] : undefined;
  const blendedR = weight > 0 ? sum / weight : recent ? validRating(recent).R : C.newRating;
  return Object.freeze({ blendedR, score0to100: athleteScore(blendedR) });
}

/**
 * @param {number} R
 * @returns {number}
 */
export function athleteScore(R) {
  finite(R, "R");
  return Math.min(100, Math.max(0, Math.round((R - C.scoreFloorStars) / C.scoreSpanStars * 100)));
}

/**
 * Hardest chart whose expected hit rate is at least 85%: `floor(R)` clamped to 2..6.
 * @param {number} R
 * @returns {AthleteChartLevel}
 */
export function targetLevel(R) {
  finite(R, "R");
  let level = C.minLevel;
  for (let D = C.minLevel; D <= C.maxLevel; D += 1) if (expectedHitRate(R, D) >= C.flowHitRate - 1e-12) level = /** @type {AthleteChartLevel} */ (D);
  return level;
}

/**
 * Song accuracy (weighted hits ÷ notes served, 0..100) and note-weighted average stars.
 * @param {readonly AthleteRatedSection[]} sections every served section, counted or not
 * @returns {AthleteSongSummary}
 */
export function songSummary(sections) {
  let notes = 0;
  let weighted = 0;
  let stars = 0;
  for (const section of sections) {
    notes += section.notes;
    weighted += section.s * section.notes;
    stars += section.stars * section.notes;
  }
  return Object.freeze({ accuracy: notes === 0 ? 0 : weighted / notes * 100, avgStars: notes === 0 ? 0 : stars / notes });
}

/**
 * Per-song difficulty controller. Feed every judged note/contact in order with
 * `recordJudgement`, and call `decide` at every 4-bar boundary (bar counted from
 * the first downbeat; multiples of 8 close sections with at least 6 notes).
 * Sparse sections stay open across boundaries. `finishSong` closes the
 * last partial section.
 * @param {{
 *   readonly rating: AthleteRating,
 *   readonly sessionMinutesAtStart: number,
 *   readonly firstSongOfSession: boolean,
 *   readonly sessionBestByLevel?: AthleteSessionBest
 * }} options
 * @returns {AthleteDifficultyController}
 */
export function createDifficultyController(options) {
  let rating = validRating(options?.rating);
  const startRating = rating;
  finite(options.sessionMinutesAtStart, "sessionMinutesAtStart");
  if (options.sessionMinutesAtStart < 0) throw new RangeError("sessionMinutesAtStart must be nonnegative");
  if (typeof options.firstSongOfSession !== "boolean") throw new TypeError("firstSongOfSession must be boolean");
  const startMinutes = options.sessionMinutesAtStart;
  /** @type {Partial<Record<AthleteChartLevel, number>>} */
  const best = {};
  for (const [key, value] of Object.entries(options.sessionBestByLevel ?? {})) {
    const level = Number(key);
    if (!isLevel(level) || typeof value !== "number" || !Number.isFinite(value)) throw new TypeError("sessionBestByLevel requires level 2..6 keys and finite values");
    best[level] = value;
  }

  let level = clampLevel(targetLevel(rating.R) - (options.firstSongOfSession ? 1 : 0));
  /** @type {AthleteServedSection[]} */
  const served = [];
  /** @type {string[]} */
  const decisions = [`start at ${level}${options.firstSongOfSession ? " (warm-up, one below target)" : ""}, rating ${fmt(rating.R)}`];
  /** Counted sections played entirely at the current level since the last change. */
  /** @type {AthleteServedSection[]} */
  let atLevel = [];
  /** Consecutive bad counted sections, across level changes. */
  let trailingBad = 0;
  let sectionsSinceStepDown = Number.POSITIVE_INFINITY;
  let stepUpsStopped = false;
  /** @type {boolean[]} */
  let recentMisses = [];
  let open = openSection();
  let lastBar = 0;
  let lastSeconds = 0;
  let finished = false;

  /** @param {AthleteJudgementInput} judgement */
  function recordJudgement(judgement) {
    if (finished) throw new Error("song already finished");
    const weight = tierWeight(judgement);
    if (weight === null) return;
    open.notes += 1;
    open.weighted += weight;
    open.starSum += level;
    open.levels.add(level);
    const miss = weight === 0;
    open.missRun = miss ? open.missRun + 1 : 0;
    open.longestMissRun = Math.max(open.longestMissRun, open.missRun);
    recentMisses.push(miss);
    if (recentMisses.length > C.recentNoteWindow) recentMisses.shift();
  }

  /** @param {number} sessionMinutes @returns {AthleteServedSection | null} counted section or null */
  function closeSection(sessionMinutes) {
    const section = open;
    open = openSection();
    if (section.notes === 0) return null;
    const counted = section.notes >= C.minimumSectionNotes;
    const singleLevel = section.levels.size === 1 ? /** @type {AthleteChartLevel} */ ([...section.levels][0]) : null;
    const result = Object.freeze({ stars: section.starSum / section.notes, notes: section.notes, s: section.weighted / section.notes, counted, longestMissRun: section.longestMissRun, singleLevel });
    served.push(result);
    if (!counted) return null;
    rating = updateRating(rating, result, { sessionMinutes });
    if (singleLevel !== null) best[singleLevel] = Math.max(best[singleLevel] ?? 0, result.s);
    if (singleLevel === level) atLevel.push(result);
    trailingBad = result.s < C.badSection ? trailingBad + 1 : 0;
    sectionsSinceStepDown += 1;
    return result;
  }

  /** @param {number} next @param {number} bar @param {string} why @returns {AthleteDifficultyDecision} */
  function change(next, bar, why) {
    const from = level;
    level = clampLevel(next);
    if (level < from) {
      sectionsSinceStepDown = 0;
      open.steppedDown = true;
    }
    atLevel = [];
    recentMisses = [];
    return note(bar, `${level > from ? "up" : "down"} to ${level}, ${why}`);
  }

  /** @param {number} bar @param {string} text @returns {AthleteDifficultyDecision} */
  function note(bar, text) {
    const reason = `bar ${bar}: ${text}`;
    decisions.push(reason);
    return Object.freeze({ level, reason });
  }

  /** @param {AthleteBoundary} boundary @returns {AthleteDifficultyDecision} */
  function decide(boundary) {
    if (finished) throw new Error("song already finished");
    const bar = boundary?.bar;
    if (!Number.isInteger(bar) || bar <= lastBar || bar % 4 !== 0) throw new RangeError("boundary.bar must be an increasing positive multiple of 4");
    finite(boundary.songSeconds, "boundary.songSeconds");
    if (boundary.songSeconds < lastSeconds) throw new RangeError("boundary.songSeconds must not go backwards");
    lastBar = bar;
    lastSeconds = boundary.songSeconds;
    const minutes = startMinutes + boundary.songSeconds / 60;
    const early = minutes < C.earlySessionMinutes;
    const late = minutes > C.lateSessionMinutes;
    const misses = recentMisses.filter(Boolean).length;
    // At most one fast step per section; a further step needs a second bad section.
    const fastTrigger = early && !open.steppedDown && misses >= C.recentMissTrigger && level > C.minLevel;

    if (bar % 8 !== 0) {
      if (fastTrigger) return change(level - 1, bar, `${misses} of last ${recentMisses.length} notes missed (early session)`);
      return note(bar, `hold at ${level} (4-bar check)`);
    }

    const steppedDownThisSection = open.steppedDown;
    const section = open.notes >= C.minimumSectionNotes ? closeSection(minutes) : null;
    const pct = section ? `${Math.round(section.s * 100)}%` : "";

    // Step down.
    // One step per section, except early in a session where a second bad section
    // in a row steps again at once even after a 4-bar step in that section.
    if (section && section.s < C.badSection) {
      let steps = 0;
      let why = "";
      if (early) {
        if (!steppedDownThisSection || trailingBad >= 2) {
          steps = 1;
          why = trailingBad >= 2 ? `second bad section in a row (early session), last ${pct}` : `last section ${pct} (early session)`;
        }
      } else if (!late) {
        if (!steppedDownThisSection) {
          steps = 1;
          why = `last section ${pct}`;
        }
      } else if (atLevel.length >= 2 && atLevel.slice(-2).every((entry) => entry.s < C.badSection)) {
        steps = 1;
        why = `two bad sections in a row (late session), ${atLevel.slice(-2).map((entry) => `${Math.round(entry.s * 100)}%`).join(", ")}`;
      }
      if (steps > 0 && level > C.minLevel) return change(level - steps, bar, why);
      if (steps > 0) return note(bar, `hold at ${level} (Easy floor), last section ${pct}`);
      if (late) return note(bar, `hold at ${level}, one bad section ${pct} (late session needs two)`);
    }
    if (fastTrigger) return change(level - 1, bar, `${misses} of last ${recentMisses.length} notes missed (early session)`);

    // Step up.
    const need = early ? 2 : 3;
    if (!early && !stepUpsStopped && atLevel.length >= 3 && best[level] !== undefined) {
      const lastThree = atLevel.slice(-3);
      const average = lastThree.reduce((sum, entry) => sum + entry.s, 0) / 3;
      if (average <= /** @type {number} */ (best[level]) - C.stopBelowSessionBest) {
        stepUpsStopped = true;
        return note(bar, `hold at ${level}, step-ups stopped for this song (last 3 sections ${Math.round(average * 100)}% vs session best ${Math.round(/** @type {number} */ (best[level]) * 100)}%)`);
      }
    }
    // While the rating is still uncertain, aim at the optimistic end of its
    // doubt (R + σ above the floor) so a new athlete is served charts that can
    // actually measure them; once σ is settled this is exactly floor(R).
    const recent = atLevel.slice(-need);
    const good = recent.length === need && recent.every((entry) => entry.s >= C.goodSection && entry.longestMissRun <= C.maxGoodMissRun);
    // A settled rating cannot leave its chart on its own: at stars D a perfect
    // section adds only K·(1 − expected(R, D)), about 0.007 stars once R nears
    // D + 1, so near-perfect Hard play never lifted floor(R) to Expert (xi5c0).
    // Good sections that each hit what an athlete one star higher is expected
    // to hit (about 97.7%) also step up. After any step down in this song,
    // including a failed step, only the rating's own target steps up again.
    const outplayed = good && sectionsSinceStepDown === Number.POSITIVE_INFINITY && recent.every((entry) => entry.s >= expectedHitRate(level + 1, level) - 1e-12);
    const target = Math.max(targetLevel(rating.R + Math.max(0, rating.sigma - C.sigmaFloor)), outplayed ? Math.min(C.maxLevel, level + 1) : C.minLevel);
    if (target <= level) return note(bar, `hold at ${level}${section ? `, last section ${pct}` : ""}, rating ${fmt(rating.R)}`);
    if (stepUpsStopped) return note(bar, `hold at ${level}, step-ups stopped for this song`);
    if (sectionsSinceStepDown < C.settleSections) return note(bar, `hold at ${level}, settling after a step down`);
    if (good) {
      return change(level + 1, bar, `last ${need === 2 ? "two" : "three"} sections ${recent.map((entry) => `${Math.round(entry.s * 100)}%`).join(", ")}`);
    }
    return note(bar, `hold at ${level}, target ${target} needs ${need} good sections in a row`);
  }

  /** @param {number} songSeconds */
  function finishSong(songSeconds) {
    if (finished) throw new Error("song already finished");
    finite(songSeconds, "songSeconds");
    closeSection(startMinutes + songSeconds / 60);
    finished = true;
    rating = guardSongRating(startRating, rating, served.filter((section) => section.counted));
    return Object.freeze({ ...songSummary(served), rating });
  }

  return Object.freeze({
    recordJudgement,
    decide,
    finishSong,
    getLevel: () => level,
    getRating: () => rating,
    getSnapshot: () => Object.freeze({
      level,
      rating,
      stepUpsStopped,
      sessionBestByLevel: Object.freeze({ ...best }),
      sections: Object.freeze([...served]),
      decisions: Object.freeze([...decisions])
    })
  });
}

/**
 * @typedef {{
 *   notes: number, weighted: number, starSum: number, missRun: number,
 *   longestMissRun: number, steppedDown: boolean, levels: Set<number>
 * }} OpenSection
 */

/** @returns {OpenSection} */
function openSection() {
  return { notes: 0, weighted: 0, starSum: 0, missRun: 0, longestMissRun: 0, steppedDown: false, levels: new Set() };
}

/** @param {AthleteJudgementInput} judgement @returns {number | null} */
function tierWeight(judgement) {
  const tier = typeof judgement === "string" ? judgement : judgement?.tier;
  if (typeof tier !== "string" || !Object.hasOwn(TIER_WEIGHT, tier)) throw new TypeError(`unknown judgement tier: ${String(tier)}`);
  return TIER_WEIGHT[/** @type {AthleteJudgementTier} */ (tier)];
}

/** @param {AthleteRating | undefined} rating @returns {AthleteRating} */
function validRating(rating) {
  if (!rating || typeof rating !== "object") throw new TypeError("rating must be an object");
  finite(rating.R, "rating.R");
  finite(rating.sigma, "rating.sigma");
  if (rating.sigma <= 0) throw new RangeError("rating.sigma must be positive");
  if (!Number.isInteger(rating.sections) || rating.sections < 0) throw new RangeError("rating.sections must be a nonnegative integer");
  return Object.isFrozen(rating) ? rating : Object.freeze({ R: rating.R, sigma: rating.sigma, sections: rating.sections });
}

/** @param {number} value @returns {value is AthleteChartLevel} */
function isLevel(value) {
  return Number.isInteger(value) && value >= C.minLevel && value <= C.maxLevel;
}

/** @param {number} value @returns {AthleteChartLevel} */
function clampLevel(value) {
  return /** @type {AthleteChartLevel} */ (Math.min(C.maxLevel, Math.max(C.minLevel, Math.floor(value))));
}

/** @param {number | undefined} value @param {string} name */
function finite(value, name) {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new TypeError(`${name} must be a finite number`);
}

/** @param {number} value */
function fmt(value) {
  return value.toFixed(2);
}
