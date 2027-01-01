// @ts-check

import {
  bodyGridDirections,
  boxingColliderRowY,
  conversionRecipeIds,
  isContentHash,
  isGameplayEvidenceSnapshot,
  isEquipmentConfigIdentity,
  copyCreatedEquipmentPose,
  isBuiltGameplayInput,
  isResolvedEquipmentPose,
  vectorLength3,
  isGameplaySessionStartRequest,
  isMediaLeaseSnapshot,
  isPrototypeTuningIdentity,
  prototypeJudgementDefaults,
  readinessStates,
  rulesetIds,
  saberCapsuleGeometry
} from "@aerobeat/web-contracts";
import { isObstacleGameplayGeometry, isObstacleGridMask, isObstacleSourceGeometry, maximumObstaclesPerChart } from "@aerobeat/web-contracts/obstacle-contracts";
import { addInterval, clipNoseSegment, coversInterval, measuredNoseSample, pointContactsObstacle, maximumObstacleSampleGapMs } from "./flow-obstacle-collision.js";
import { createFlowColliderSettings, defaultFlowColliderSettings, flowColliderSettingsBounds, flowColliderSettingsIdentity, isContinuousColliderSegment, maximumColliderJudgementAgeMs, maximumColliderSampleFreshnessMs, maximumColliderSampleGapMs, matchesAuthoredDirection, measuredColliderSample, wristBombSphereContactsFlowTarget, xrFlowRowY } from "./flow-collider-collision.js";
import { boxingTargetHeightWorldY, boxingColliderSettingsIdentity, boxingHookInwardShare, createBoxingColliderSettings, defaultBoxingColliderSettings, guardGestureFromEvidence, matchesBoxingAuthoredDirection, boxingColliderTargetCenter } from "./boxing-collider-collision.js";
import { renameSplicedEvent } from "./chart-seam.js";
import { createKneeColliderSettings, defaultKneeColliderSettings, kneeColliderSettingsIdentity } from "./knee-collider-collision.js";
import { advanceKneeHandSequence, createKneeHandSequenceConfig, createKneeHandSequenceState, getKneeHandSequenceView } from "./knee-hand-sequence.js";
import { colliderBackFaceTimestampMs, effectivePlayNoteAfterWindowMs, equipmentPoseAnchorEpsilonWu, resolvedGloveObbContactsBoxingTarget, resolvedSaberCapsuleContactsFlowTarget, sweptGloveObbContactsBoxingTarget, sweptSaberContactsFlowTarget, internalFlowFirstContactSliceT, sweptPoseHistoryMarginMs, pushPoseHistory, xrFlowEarlyWindowMs, resolvePoseAt, resolvePoseAnchorAt, sweptFlowWindowMissesHistory, sweptBoxingWindowMissesHistory, forgetJudgedNote } from "./equipment-pose-collision.js";
import {
  cloneGameplayData,
  compareCodePoints,
  gameplayError,
  isPlainRecord,
  requireDataRecordFields,
  requireNonNegativeNumber,
  requireRecord,
  requireString,
  requireStringArray
} from "./data.js";

/** @typedef {Readonly<Record<string, unknown>>} DataRecord */
/** @typedef {import("@aerobeat/web-contracts").AeroGameplayEvidenceSnapshot} AeroGameplayEvidenceSnapshot */
/** @typedef {import("@aerobeat/web-contracts").AeroGameplayJudgementV2} AeroGameplayJudgement */
/** @typedef {import("@aerobeat/web-contracts").AeroGameplaySessionState} AeroGameplaySessionState */
/** @typedef {import("@aerobeat/web-contracts").AeroGameplaySessionPurpose} AeroGameplaySessionPurpose */
/** @typedef {import("@aerobeat/web-contracts").AeroCountdownReason} AeroCountdownReason */
/** @typedef {Readonly<{songTimeMs:number,measurementTimestampMs:number,sourceFrameId:string,calibrationId:string,sx:number,sy:number}>} NoseSample */
/** @typedef {Readonly<{songTimeMs:number,measurementTimestampMs:number,sourceFrameId:string,sourceIdentity:string,calibrationId:string,sx:number,sy:number}>} ColliderSample */
/** @typedef {{coverage: readonly Readonly<{startMs:number,endMs:number}>[], contact: readonly Readonly<{startMs:number,endMs:number}>[], firstContactTimelinePositionMs:number|null, contactEpisodeId:string|null, evidenceFrameId:string|null, calibrationId:string|null, consequenceApplied:boolean}} ObstacleState */
/** @typedef {{leftCoverage: readonly Readonly<{startMs:number,endMs:number}>[],rightCoverage:readonly Readonly<{startMs:number,endMs:number}>[],contactTimelinePositionMs:number|null,consequenceApplied:boolean}} BombState */
/** @typedef {Readonly<{schema:"aerobeat/visual_test_interaction",version:1,mode:"production_judgement",epoch:number,activationTimelineMs:number}>} VisualTestInteraction */
/** @typedef {import("@aerobeat/web-contracts").AeroResolvedEquipmentPose} AeroResolvedEquipmentPose */

const FLOW_COLLIDER_RULESET = "flow_colliders_v1";
/** Retired Flow Grid ruleset, still accepted as a flow-mode variant input for historical reads. */
const FLOW_GRID_RULESET = "flow_grid_v2";
/** The 0.0.52 collider-scored boxing ruleset; beats are swept 2.5D contacts at reach rows. */
const BOXING_COLLIDER_RULESET = "boxing_collider_v1";
const BOXING_KNEE_RULESET = "boxing_collider_knee_v1";
/** 0.1.1 (m5ix.25): the VR-controller collider chart (denser 200 ms floor); judged exactly like the no-knee chart. */
const BOXING_VR_RULESET = "boxing_collider_vr_v1";
/** Radio live entry: events due at or before go + this grace are never judged and never become misses. */
const LIVE_GO_GRACE_MS = 500;
/** @param {unknown} id */
function isBoxingColliderRuleset(id) { return id === BOXING_COLLIDER_RULESET || id === BOXING_KNEE_RULESET || id === BOXING_VR_RULESET; }

/** @type {readonly string[]} */
const CHECKPOINT_ACTIONS = Object.freeze(["guard", "squat", "weave_left", "weave_right"]);
/** @type {readonly string[]} */
const PUNCH_ACTIONS = Object.freeze(["straight_left", "straight_right", "hook_left", "hook_right", "uppercut_left", "uppercut_right"]);
/** @type {readonly string[]} */
const SUPPORTED_MODIFIERS = Object.freeze(["any_punch", "cross_body", "knee_drop_upper_body_v1", "no_obstacles", "no_bombs", "no_squats", "no_weaves", "obstacle_visual_only", "seated", "one_handed_left", "one_handed_right", "mirror", "speed_slow", "speed_fast"]);

/**
 * @typedef {Object} GameplayCoordinatorOptions
 * @property {string} [sessionId]
 * @property {string} [instanceId]
 * @property {number} [countdownStepMs]
 * @property {(error: unknown) => void} [onListenerError]
 * @property {import("./equipment-pose-collision.js").ReprojectEquipmentPose} [reprojectEquipmentPose] Trusted projection owner for reconstructed interior poses.
 * @property {number} [flowSaberGripSlide] Trusted webcam Flow grip slide (bwbkg), in saber-local units: a webcam Flow pose's
 * anchor may sit at its measured wrist + slide x pose.scale x (pose orientation applied to local +X). Default 0.
 */

/**
 * @typedef {Object} GameplayContentConfiguration
 * @property {string} packageId
 * @property {DataRecord} selectedVariant
 * @property {readonly DataRecord[]} resolvedEvents
 * @property {DataRecord} [profileIdentity]
 * @property {DataRecord} [scoringSettings]
 * @property {DataRecord} [flowColliderSettings]
 * @property {DataRecord} [boxingColliderSettings]
 * @property {DataRecord} [kneeColliderSettings] Knee-only score settings; rejected by all other rulesets.
 * @property {boolean} [obstaclesEnabled]
 * @property {readonly DataRecord[]} [shadowVariants]
 */

const leftWristRoles = Object.freeze(/** @type {const} */ (["left_wrist"]));
const rightWristRoles = Object.freeze(/** @type {const} */ (["right_wrist"]));
const bothWristRoles = Object.freeze(/** @type {const} */ (["left_wrist", "right_wrist"]));
/** Widest timing window either collider settings contract accepts. */
const maximumNoteTimingWindowMs = flowColliderSettingsBounds.timingWindowMs.maximum;

/**
 * Create a deterministic per-game session coordinator. Wall timestamps drive safety/countdown;
 * the injected audio clock is the sole gameplay timeline authority.
 *
 * @param {GameplayCoordinatorOptions} [options]
 */
export function createAeroGameplaySessionCoordinator(options = {}) {
  const normalizedOptions = normalizeOptions(options);
  const sessionId = normalizedOptions.sessionId;
  const instanceId = normalizedOptions.instanceId;
  const countdownStepMs = normalizedOptions.countdownStepMs;
  const reprojectEquipmentPose = normalizedOptions.reprojectEquipmentPose;
  const flowSaberGripSlide = normalizedOptions.flowSaberGripSlide;
  const listeners = new Set();
  let destroyed = false;
  let generation = 0;
  let state = /** @type {AeroGameplaySessionState} */ ("idle");
  let sessionPurpose = /** @type {AeroGameplaySessionPurpose} */ ("play");
  /** Pointer Play uses flat scoring without a camera lease. */
  let sessionInputKind = /** @type {"camera" | "xr" | "pointer"} */ ("camera");
  /** VR Boxing: target half-size (WU) widened by the glove's reach; a real punch's speed and direction share. The punch check looks back 200 ms: Derrick's straights peak 165-245 ms before the glove meets the target, by then already pulling back (5ovqk). */
  const xrBoxingTargetHalfSizeWu = 0.65, xrBoxingTargetHalfDepthWu = 0.35,
xrPunchLookbackMs = 200, xrPunchMinSpeedWuPerS = 3, xrPunchDirectionShare = 0.45, xrHookInwardShare = boxingHookInwardShare;
/** How far xrPunchQualifies reads around a contact (40 ms either side of each look back), with 1 ms to spare. */
const xrPunchVerdictReach = Object.freeze({ beforeMs: xrPunchLookbackMs + 41, afterMs: 41 });
  /**
   * Webcam has no real depth: the glove sits on the hit plane, so the target's depth is its timing
   * window (notes move 0.006 WU/ms). Depth plus the 0.51 WU glove spans the whole ±window: 1.65 WU
   * at the default 180 ms (z0sc2; a zero-thickness square met the glove for only ~85 ms).
   * @param {number} windowMs
   */
  const webcamBoxingTargetHalfDepthWu = (windowMs) => Math.max(0, windowMs * 0.006 - 0.255);
  // Configuration-only temporal rules for recorded Play, never input authority.
  let recordedPlayReplay = false;
  let timestampMs = 0;
  let timelinePositionMs = 0;
  let packageId = null;
  let variant = /** @type {DataRecord | null} */ (null);
  let profileIdentity = /** @type {DataRecord} */ (defaultProfileIdentity());
  let scoringSettings = /** @type {DataRecord} */ (defaultScoringSettings());
  let flowColliderSettings = /** @type {DataRecord} */ (defaultFlowColliderSettings);
  let boxingColliderSettings = /** @type {DataRecord} */ (defaultBoxingColliderSettings);
  let kneeColliderSettings = /** @type {DataRecord} */ (defaultKneeColliderSettings);
  /** Live presentation-aligned Boxer heights, separate from run-locked settings and authored events. */
  let boxingHeightTuning = /** @type {Readonly<{shoulderWorldY:number, offsets:Readonly<Record<"straight"|"hook"|"uppercut"|"guard"|"knee",number>>, tierSpacingWorldUnits?:number, rowReach?:Readonly<{topRowReachWU:number,bottomRowReachWU:number}>}> | null} */ (null);
  /** Private per-event reducer state; canonical event identity still owns scoring. */
  const kneeHandSequences = /** @type {Map<string,{event:DataRecord,config:ReturnType<typeof createKneeHandSequenceConfig>,state:ReturnType<typeof createKneeHandSequenceState>}>} */ (new Map());
  let events = /** @type {readonly DataRecord[]} */ (Object.freeze([]));
  /** @type {{plan:DataRecord, equipmentConfigIdentities:DataRecord, segments:readonly {startMs:number,endMs:number,configuration:ReturnType<typeof normalizeContentConfiguration>,events:readonly DataRecord[]}[]} | null} */
  let authoredModePlan = null;
  let authoredModeCursor = 0;
  /** @type {DataRecord | null} */
  let authoredHeadingPlan = null;
  let authoredHeadingCursor = 0;
  const authoredEquipmentIdentities = /** @type {Map<string,string>} */ (new Map());
  let contentGeneration = 0;
  let eventTruth = new WeakMap();
  /** Live chart swaps score into the song's starting chart partition so score and combo carry over. */
  let liveSwapScoreVariant = /** @type {DataRecord | null} */ (null);
  /** @type {DataRecord[]} */
  const chartSwaps = [];
  let shadowVariants = /** @type {readonly DataRecord[]} */ (Object.freeze([]));
  let calibrationId = null;
  let safetyReady = false;
  let freshCalibrationRequired = true;
  let pauseReason = /** @type {string | null} */ (null);
  let countdown = /** @type {DataRecord} */ (inactiveCountdown(0));
  let countdownStepStartedAtMs = 0;
  let countdownTimelinePositionMs = 0;
  let countdownReason = /** @type {AeroCountdownReason | null} */ (null);
  let invalidatedCalibrationId = /** @type {string | null} */ (null);
  let lastInput = /** @type {DataRecord | null} */ (null);
  let latestEvidence = /** @type {AeroGameplayEvidenceSnapshot | null} */ (null);
  let latestEvidenceTimelineMs = 0;
  let lastEvidenceFrameId = null;
  // F4 (0.0.60): frozen frames reuse one held measuredSourceFrameId every tick,
  // so the nose path tracks the frozen tick that last advanced the obstacle
  // contact state (null for measured frames) to detect a strictly increasing
  // tick (new frame), an equal tick (idempotent re-publish), or a lower tick
  // (new freeze episode -> re-baseline). Mirrors lastColliderFrame.frozenTickId.
  let lastEvidenceFrameFrozenTickId = /** @type {number | null} */ (null);
  let leaseSnapshot = /** @type {DataRecord | null} */ (null);
  const judgedIds = new Set();
  /** Qualified noncontact Flow notes remain private until their existing Miss boundary. */
  const pendingFlowNearIds = new Set();
  // Diagnostic evidence only; never changes contact selection or score.
  const rejectedFlowDirectionIds = new Set();
  /** 0.0.61 (kpxg): flow_colliders_v1 wall ids finalized into `hazardOutcomes`
   * (kind "wall") EXACTLY ONCE. The flow wall exclusion filter checks this Set
   * (O(1)) instead of scanning `obstacleOutcomes` — the array flow walls never
   * enter (they finalize into `hazardOutcomes`). Without it every EXPIRED wall
   * was re-finalized on every 16ms tick, growing `hazardOutcomes` quadratically
   * (~300 MB at 15 min). Cleared with the run truth. */
  const finalizedObstacleIds = new Set();
  /** t4ia3: the direction predicates read a sample pair and return at once, so one pair is reused. */
  const directionFrom = { songTimeMs: 0, measurementTimestampMs: 0, sourceFrameId: "spline-direction-from", sourceIdentity: "", calibrationId: "", sx: 0, sy: 0, sz: 0 };
  const directionTo = { songTimeMs: 0, measurementTimestampMs: 0, sourceFrameId: "spline-direction-to", sourceIdentity: "", calibrationId: "", sx: 0, sy: 0, sz: 0 };
  const directionPair = { first: directionFrom, second: directionTo };
  // Working anchors of one punch speed check.
  const punchFrom = { sx: 0, sy: 0, sz: 0 }, punchTo = { sx: 0, sy: 0, sz: 0 };
  /** O(1) mirrors of the append-only outcome arrays (cleared with the run truth). */
  const obstacleOutcomeIds = new Set();
  const bombOutcomeIds = new Set();
  /** t4ia3: judgedIds kept in compareCodePoints order, so publishing never re-sorts the set. */
  const sortedJudgedIds = /** @type {string[]} */ ([]);
  /** t4ia3: per chart array, the leading events each finalize loop can never act on again.
   * Judgements, outcomes and exclusions only accumulate until clearRunTruth drops the cursors. */
  let colliderCursors = new WeakMap();
  let obstacleLists = new WeakMap();
  /** 0.0.61 (kpxg): true when a `hazardOutcomes` push happened since the last
   * sort. The per-tick hazard sort is skipped when false (a no-op on an already
   * sorted array) — kills the late-song O(n log n) churn over the outcome array.
   * Reset after each sort and with the run truth. */
  let hazardOutcomesDirty = false;
  let activeIds = new Set();
  const judgements = /** @type {AeroGameplayJudgement[]} */ ([]);
  const shadowJudgements = /** @type {AeroGameplayJudgement[]} */ ([]);
  const shadowConsumed = new Set();
  const consumedActions = new Set();
  const consumedGuardPunchWindows = new Map();
  const partitions = new Map();
  const obstacleStates = /** @type {Map<string, ObstacleState>} */ (new Map());
  const obstacleOutcomes = /** @type {DataRecord[]} */ ([]);
  const occupiedObstacleIds = new Set();
  /** Presentation-only hazard contact episode state (flow_colliders_v1 play purpose only). */
  let hazardContactSinceMs = null;
  let hazardContactReleasedAtMs = null;
  let previousNoseSample = /** @type {NoseSample | null} */ (null);
  /* 69p6x: session timeline position when previousNoseSample was adopted (hold vs rollback). */
  let previousNoseTimelineMs = 0;
  let lastObstacleSourceIdentity = /** @type {string | null} */ (null);
  let obstacleEpisodeOrdinal = 0;
  const bombStates = /** @type {Map<string, BombState>} */ (new Map());
  const hazardOutcomes = /** @type {DataRecord[]} */ ([]);
  let previousLeftWristSample = /** @type {ColliderSample | null} */ (null);
  let previousRightWristSample = /** @type {ColliderSample | null} */ (null);
  /** Bounded per-wrist judge-space history (last ~150ms, ascending
   * measurement timestamps) retained for authored cut-direction continuity. */
  let leftWristHistory = /** @type {ReadonlyArray<Readonly<{t:number,x:number,y:number}>>} */ (Object.freeze([]));
  let rightWristHistory = /** @type {ReadonlyArray<Readonly<{t:number,x:number,y:number}>>} */ (Object.freeze([]));
  /** Bounded per-role FULL resolved-pose history (`{t, pose}`) feeding the
   * time-based (swept) collider hit test. Trimmed to cover the deepest legal
   * timing window plus margin; see sweptPoseHistoryMarginMs. */
  let leftPoseHistory = /** @type {ReadonlyArray<Readonly<{t:number, pose: AeroResolvedEquipmentPose}>>} */ (Object.freeze([]));
  let rightPoseHistory = /** @type {ReadonlyArray<Readonly<{t:number, pose: AeroResolvedEquipmentPose}>>} */ (Object.freeze([]));
  /** Internal hit-depth-half tracking (front = early, back = late) for
   * collider hits. Not part of the public AeroGameplayJudgementV2 contract;
   * read by later Great/Good scoring. Keyed by eventId. */
  const hitDepthHalfByEventId = /** @type {Map<string, "front" | "back">} */ (new Map());
  /** Frozen, private presentation hints for accepted Flow note hits only. */
  const flowSliceByEventId = /** @type {Map<string, number>} */ (new Map());
  /** Pre-push per-wrist histories retained as immutable diagnostics for
   * authored direction decisions. Resolved equipment poses, not these arrays,
   * are the sole collision-volume authority. */
  let exposedLeftWristHistory = /** @type {ReadonlyArray<Readonly<{t:number,x:number,y:number}>> | null} */ (null);
  let exposedRightWristHistory = /** @type {ReadonlyArray<Readonly<{t:number,x:number,y:number}>> | null} */ (null);
  let lastColliderFrame = /** @type {Readonly<{frameId:string,measurementTimestampMs:number,calibrationId:string,sourceIdentity:string,frozenTickId:number | null}> | null} */ (null);
  let leftWristBaselineRequired = false;
  let rightWristBaselineRequired = false;
  let noseBaselineRequired = false;
  let pendingHazardBreak = false;
  let pendingBombContacts = 0;
  let pendingObstacleContacts = 0;
  let obstaclesEnabled = true;
  let visualTestInteraction = /** @type {VisualTestInteraction | null} */ (null);
  let lastVisualTestInteractionEpoch = /** @type {number | null} */ (null);
  const visualTestExcludedEventIds = new Set();
  let seekExcludedThroughMs = -1;
  /** Radio live entry: countdowns run over still-playing audio and non-judging states follow the moving clock. */
  let liveEntry = false;
  /** Song position where the active live countdown goes live; null until scheduled or first counted. */
  let liveGoPositionMs = /** @type {number | null} */ (null);
  /** Song position of the run's first live go (partial-run join time). */
  let liveJoinedAtMs = /** @type {number | null} */ (null);
  /** Latest live exclusion boundary (go + grace); events at or before it are never judged. */
  let liveExcludedThroughMs = /** @type {number | null} */ (null);
  /** Join warm-up: until the athlete's first hit, misses are not judged and hazards do not exist. */
  let joinWarmup = false;
  /** The armed warm-up is a lobby join still waiting for its first hit: that hit records the join time. */
  let joinPending = false;
  /** The run has reached play, so any later countdown is a resume even when it restarts from calibration. */
  let runHasPlayed = false;
  /** Hazards starting at or before this stay uncollidable after a warm-up (first hit + grace). */
  let hazardExcludedThroughMs = /** @type {number | null} */ (null);
  let equipmentConfigIdentityValue = /** @type {string | null} */ (null);
  let frameEquipmentPoses = /** @type {ReadonlyMap<string, AeroResolvedEquipmentPose>} */ (new Map());
  /** An accepted publication may repeat on render ticks without becoming new evidence. */
  let lastColliderPublication = /** The evidence is the coordinator's own validated clone; its JSON is built only when a repeat is compared.
   * @type {{sourceIdentity:string,calibrationId:string,evidence:AeroGameplayEvidenceSnapshot,evidenceJson:string|null,poses:ReadonlyMap<string,AeroResolvedEquipmentPose>} | null} */ (null);
  let colliderIdleFrame = false;
  // 14zh3: share the unchanged frozen snapshot collections between publishes. Every flag is
  // invalidated only at the mutating call sites (push, sort, clear, replace); a per-frame
  // advance rebuilds just the small session/countdown objects and the top-level freeze.
  let snapshotJudgements = null, snapshotShadowJudgements = null, snapshotObstacleOutcomes = null, snapshotHazardOutcomes = null, snapshotScorePartitions = null, snapshotChartSwaps = null, snapshotActiveEventIds = null, snapshotJudgedEventIds = null;
  let judgementsDirty = true, shadowJudgementsDirty = true, obstacleOutcomesDirty = true, hazardOutcomesCacheDirty = true, scorePartitionsDirty = true, chartSwapsDirty = true, activeEventIdsDirty = true, judgedEventIdsDirty = true;
  // 0.0.61 pattern: the obstacleOutcomes sort only runs when a push marked the array unsorted,
  // and the cache invalidates whenever the sort runs (it can reorder outcomes with no push).
  let obstacleOutcomesUnsorted = false;
  const EMPTY_KNEE_HAND_SEQUENCES = Object.freeze([]);
  // t4ia3: small frozen snapshot records reused while their inputs are unchanged.
  let snapshotSafety = null, snapshotHazardContact = null, snapshotWristHistory = null, snapshotVariantSource = null, snapshotVariant = null;
  let snapshot = makeSnapshot(null);

  const service = Object.freeze({
    configureContent,
    prepareContentEvents,
    configureAuthoredModePlan,
    configureAuthoredHeadingPlan,
    configureKneeColliderSettings,
    setBoxingHeightTuning,
    requestStart,
    pause,
    resume,
    advance,
    synchronizePausedClock,
    setLiveEntry,
    setJoinWarmup,
    goLive,
    seekTo,
    seekAndPlay,
    applyFutureContent,
    applyLiveChartSwap,
    setActiveEventIds,
    setLeaseSnapshot,
    stop,
    reset,
    getSnapshot: () => snapshot,
    getJudgements: () => Object.freeze([...judgements]),
    getObstacleOutcomes: () => Object.freeze([...obstacleOutcomes]),
    getHazardOutcomes: () => Object.freeze([...hazardOutcomes]),
    getScorePartitions: () => Object.freeze([...partitions.values()].map((entry) => Object.freeze({ ...entry }))),
    [Symbol.for("aerobeat.web-gameplay.internal-flow-slice")]: (eventId) => typeof eventId === "string" ? flowSliceByEventId.get(eventId) ?? null : null,
    // 14zh3: pure uncached snapshot build for the regression test; never reads or writes the cache.
    [Symbol.for("aerobeat.web-gameplay.internal-uncached-snapshot")]: () => buildUncachedSnapshot(),
    subscribe,
    destroy
  });
  return service;

  /**
   * Check and copy part of a chart ahead of configureContent, so a caller can spread the work over frames.
   * Changes no session state. Returns the next index to prepare, or the chart length when done.
   * @param {{selectedVariant: unknown, resolvedEvents: readonly unknown[]}} content @param {number} start @param {number} count
   */
  function prepareContentEvents(content, start, count) {
    assertOpen();
    const selectedVariant = normalizeVariant(content.selectedVariant), key = eventVariantKey(selectedVariant), entries = content.resolvedEvents;
    const end = Math.min(entries.length, start + count);
    for (let index = start; index < end; index += 1) {
      const entry = entries[index];
      if (preparedEvent(entry)?.key === key) continue;
      // Only data that can never change may be reused later.
      if (isDeepFrozen(entry)) {
        const prepared = { key, entry, event: normalizeEvent(requireRecord(entry, "content_event_invalid"), selectedVariant) };
        const beat = /** @type {{authoredBeat?: unknown}} */ (entry).authoredBeat;
        preparedEvents.set(/** @type {object} */ (entry), prepared);
        if (beat !== null && typeof beat === "object") preparedEvents.set(beat, prepared);
      }
    }
    return end;
  }

  /**
   * Exact purpose options optionally add recordedPlayReplay:true for visual_test
   * temporal rules only. This is not input authority and cannot start as Play.
   * @param {GameplayContentConfiguration} configuration
   * @param {unknown} [options]
   */
  function configureContent(configuration, options) {
    assertOpen();
    return configureNormalizedContent(normalizeContentConfiguration(configuration), normalizeContentConfigurationOptions(options));
  }

  /** @param {ReturnType<typeof normalizeContentConfiguration>} configuration @param {ReturnType<typeof normalizeContentConfigurationOptions>} nextOptions @param {typeof authoredModePlan} [nextAuthoredPlan] */
  function configureNormalizedContent(configuration, nextOptions, nextAuthoredPlan = null) {
    const nextPurpose = nextOptions.purpose;
    const preserveVisualTest = nextPurpose === "visual_test" && sessionPurpose === "visual_test" && (state === "playing" || state === "paused_manual");
    const preservedVisualTestState = state;
    const preservedVisualTestPauseReason = pauseReason;
    const preservedVisualTestTimelinePositionMs = timelinePositionMs;
    const { nextPackageId, nextVariant, nextEvents, nextProfileIdentity, nextScoringSettings, nextFlowColliderSettings, nextBoxingColliderSettings, nextKneeColliderSettings, nextObstaclesEnabled, nextShadowVariants } = configuration;
    const nextContentGeneration = contentGeneration + 1;
    const nextEventTruth = bindEventTruth(nextEvents, nextPackageId, nextContentGeneration, nextVariant, nextProfileIdentity, nextScoringSettings, nextFlowColliderSettings, nextBoxingColliderSettings, nextKneeColliderSettings);
    if (nextAuthoredPlan) for (const segment of nextAuthoredPlan.segments) {
      const c = segment.configuration;
      const truth = makeEventTruth(c.nextPackageId, nextContentGeneration, c.nextVariant, c.nextProfileIdentity, c.nextScoringSettings, c.nextFlowColliderSettings, c.nextBoxingColliderSettings, c.nextKneeColliderSettings);
      for (const event of segment.events) nextEventTruth.set(event, truth);
    }
    authoredHeadingPlan = null;
    authoredHeadingCursor = 0;
    authoredModePlan = nextAuthoredPlan;
    authoredModeCursor = 0;
    authoredEquipmentIdentities.clear();
    packageId = nextPackageId;
    variant = nextVariant;
    contentGeneration = nextContentGeneration;
    eventTruth = nextEventTruth;
    events = nextEvents;
    profileIdentity = nextProfileIdentity;
    scoringSettings = nextScoringSettings;
    flowColliderSettings = nextFlowColliderSettings;
    boxingColliderSettings = nextBoxingColliderSettings;
    kneeColliderSettings = nextKneeColliderSettings;
    obstaclesEnabled = nextObstaclesEnabled;
    shadowVariants = nextShadowVariants;
    clearRunTruth();
    sessionPurpose = nextPurpose;
    recordedPlayReplay = nextOptions.recordedPlayReplay;
    if (nextPurpose === "visual_test") {
      state = preserveVisualTest ? preservedVisualTestState : "idle";
      pauseReason = preserveVisualTest ? preservedVisualTestPauseReason : null;
      if (preserveVisualTest) timelinePositionMs = preservedVisualTestTimelinePositionMs;
      calibrationId = null;
      invalidatedCalibrationId = null;
      safetyReady = false;
      freshCalibrationRequired = true;
    } else {
      state = "calibrating";
      pauseReason = "calibration_required";
    }
    generation += 1;
    publish(null);
    return snapshot;
  }

  /** Configure the existing pure planner's baked Mixed plan before a run. @param {unknown} value @param {unknown} [options] */
  function configureAuthoredModePlan(value, options) {
    assertOpen();
    if (state !== "idle" && state !== "calibrating" && state !== "completed") throw gameplayError("authored_mode_plan_locked", "Authored plans are configured between runs");
    const source = requireDataRecordFields(value, "authored_mode_plan_invalid", ["plan", "flowConfiguration", "boxingConfiguration", "equipmentConfigIdentities"]);
    const equipmentConfigIdentities = requireRecord(source.equipmentConfigIdentities, "authored_mode_plan_invalid");
    requireDataRecordFields(equipmentConfigIdentities, "authored_mode_plan_invalid", ["flow", "boxing"]);
    if (!isEquipmentConfigIdentity(equipmentConfigIdentities.flow) || !isEquipmentConfigIdentity(equipmentConfigIdentities.boxing)) throw gameplayError("authored_mode_plan_invalid", "Authored collider charts require both run-locked equipment identities");
    const nextOptions = normalizeContentConfigurationOptions(options);
    const plan = requireRecord(source.plan, "authored_mode_plan_invalid", 1500000);
    requireDataRecordFields(plan, "authored_mode_plan_invalid", ["variant", "initialState", "transitions", "cueDurationMs"]);
    const initial = requireDataRecordFields(plan.initialState, "authored_mode_plan_invalid", ["mode"]);
    if (plan.variant !== "mixed" || initial.mode !== "flow" || !Array.isArray(plan.transitions)) throw gameplayError("authored_mode_plan_invalid", "Expected a Mixed plan starting in Flow");
    const cueDurationMs = Object.hasOwn(plan, "cueDurationMs") ? requireNonNegativeNumber(plan.cueDurationMs, "authored_mode_plan_invalid") : null;
    if (cueDurationMs === 0) throw gameplayError("authored_mode_plan_invalid", "Cue duration must be positive");
    const flow = normalizeContentConfiguration(source.flowConfiguration);
    const boxing = normalizeContentConfiguration(source.boxingConfiguration);
    if (flow.nextVariant.mode !== "flow" || boxing.nextVariant.mode !== "boxing" || flow.nextPackageId !== boxing.nextPackageId) throw gameplayError("authored_mode_plan_invalid", "Authored charts must share a package and have the correct modes");
    const cuts = [];
    const ids = new Set();
    let previousCut = -1;
    let mode = "flow";
    for (const entry of plan.transitions) {
      const transition = requireDataRecordFields(entry, "authored_mode_plan_invalid", ["id", "sourceCandidateId", "sourceCandidateKind", "cueTimeMs", "cutTimeMs", "authoredBeat", "state"]);
      const id = requireString(transition.id, "authored_mode_plan_invalid");
      requireString(transition.sourceCandidateId, "authored_mode_plan_invalid");
      const cue = requireNonNegativeNumber(transition.cueTimeMs, "authored_mode_plan_invalid");
      const cut = requireNonNegativeNumber(transition.cutTimeMs, "authored_mode_plan_invalid");
      requireNonNegativeNumber(transition.authoredBeat, "authored_mode_plan_invalid");
      const nextState = requireDataRecordFields(transition.state, "authored_mode_plan_invalid", ["mode"]);
      const nextMode = mode === "flow" ? "boxing" : "flow";
      if (ids.has(id) || cut <= previousCut || cue > cut || (cueDurationMs !== null && (cue >= cut || Math.abs(cut - cue - cueDurationMs) > 1e-6)) || (transition.sourceCandidateKind !== "section" && transition.sourceCandidateKind !== "drop" && transition.sourceCandidateKind !== "authored") || nextState.mode !== nextMode) throw gameplayError("authored_mode_plan_invalid", "Expected unique chronological alternating mode cuts");
      ids.add(id); cuts.push(cut); previousCut = cut; mode = nextMode;
    }
    const selectedIds = new Set();
    const segments = [];
    for (let index = 0; index <= cuts.length; index += 1) {
      const configuration = index % 2 === 0 ? flow : boxing;
      const startMs = index === 0 ? 0 : cuts[index - 1];
      const endMs = cuts[index] ?? Infinity;
      const selected = configuration.nextEvents.filter((event) => Number(event.centerTimestampMs) >= startMs && Number(event.centerTimestampMs) < endMs);
      for (const event of selected) {
        const span = authoredEventSpan(event, configuration);
        if ((index > 0 && span.startMs <= startMs) || span.endMs >= endMs) throw gameplayError("authored_mode_cut_unsafe", "An authored cut intersects a selected event's active or late-judgement span");
        if (selectedIds.has(String(event.eventId))) throw gameplayError("event_id_duplicate", "Selected authored event IDs must be unique");
        selectedIds.add(String(event.eventId));
      }
      segments.push(Object.freeze({ startMs, endMs, configuration, events: Object.freeze(selected) }));
    }
    if (selectedIds.size > 100000) throw gameplayError("content_events_invalid", "Authored content exceeds the event limit");
    return configureNormalizedContent(flow, nextOptions, { plan, equipmentConfigIdentities, segments: Object.freeze(segments) });
  }

  /** Configure the closed planner's optional heading plan after content/Mixed, before start. @param {unknown} value */
  function configureAuthoredHeadingPlan(value) {
    assertConfigured();
    if (state !== "idle" && state !== "calibrating" && state !== "completed") throw gameplayError("authored_heading_plan_locked", "Authored heading plans are configured between runs");
    const code = "authored_heading_plan_invalid";
    const plan = requireRecord(value, code, 1500000);
    const laneTurns = plan.variant === "lane-turns";
    requireDataRecordFields(plan, code, laneTurns ? ["variant", "initialState", "transitions"] : ["variant", "initialState", "transitions", "cueDurationMs"]);
    if ((!laneTurns && plan.variant !== "ninety" && plan.variant !== "full-circle") || !Array.isArray(plan.transitions) || plan.transitions.length > 4096) throw gameplayError(code, "Expected a closed ninety or full-circle plan");
    const fullCircle = plan.variant === "full-circle";
    const cueDurationMs = Object.hasOwn(plan, "cueDurationMs") ? requireNonNegativeNumber(plan.cueDurationMs, code) : null;
    if (cueDurationMs === 0) throw gameplayError(code, "Cue duration must be positive");
    const authoredRoute = !laneTurns && !fullCircle && plan.transitions.length > 0 && plan.transitions.every(transition => transition?.sourceCandidateKind === "authored");
    if (!laneTurns && (fullCircle ? plan.transitions.length % 12 !== 0 : !authoredRoute && plan.transitions.length % 4 !== 0)) throw gameplayError(code, "Expected complete full-circle rotations or a complete detected ninety excursion");
    const offsets = [0, 1, 2, 1, 0, -1, -2, -1];
    let previousPosition = 0;
    /** @param {unknown} value @param {number} index */
    function validateHeadingState(value, index) {
      const heading = requireDataRecordFields(value, code, ["clockPosition", "headingDegrees"]);
      if (laneTurns) {
        const clock = heading.clockPosition;
        if (!Number.isInteger(clock) || Number(clock) < 1 || Number(clock) > 12) throw gameplayError(code, "Expected a numeric clock from1 through12");
        const position = Number(clock) % 12;
        const delta = ((position - previousPosition + 18) % 12 - 6) * 30;
        if (heading.headingDegrees !== position * 30 || (index === 0 ? position !== 0 : ![30, 60, 90].includes(Math.abs(delta))) || (index === plan.transitions.length && position !== 0)) throw gameplayError(code, "Expected coherent shortest signed thirty, sixty or ninety-degree turns starting and ending forward12");
        previousPosition = position;
      } else if (authoredRoute) {
        if (![10, 11, 12, 1, 2].includes(heading.clockPosition)) throw gameplayError(code, "Expected a numeric authored clock within10 through2");
        const position = heading.clockPosition === 12 ? 0 : Number(heading.clockPosition);
        const distance = Math.abs(position - previousPosition);
        if (heading.headingDegrees !== position * 30 || (index === 0 ? position !== 0 : Math.min(distance, 12 - distance) !== 1) || (index === plan.transitions.length && position !== 0)) throw gameplayError(code, "Expected adjacent authored thirty-degree steps within clocks10 through2 ending forward12");
        previousPosition = position;
      } else {
        const position = fullCircle ? index % 12 : (offsets[index % offsets.length] + 12) % 12;
        if (heading.clockPosition !== (position || 12) || heading.headingDegrees !== position * 30) throw gameplayError(code, "Expected the planner's numeric clockwise thirty-degree state sequence");
      }
    }
    validateHeadingState(plan.initialState, 0);
    let previousCut = -1;
    let previousBeat = -1;
    const ids = new Set();
    const cuts = [];
    for (let index = 0; index < plan.transitions.length; index += 1) {
      const transition = requireDataRecordFields(plan.transitions[index], code, ["id", "sourceCandidateId", "sourceCandidateKind", "cueTimeMs", "cutTimeMs", "authoredBeat", "state"]);
      const candidate = requireString(transition.sourceCandidateId, code);
      const id = transition.id;
      const cue = requireNonNegativeNumber(transition.cueTimeMs, code);
      const cut = requireNonNegativeNumber(transition.cutTimeMs, code);
      const beat = requireNonNegativeNumber(transition.authoredBeat, code);
      if (typeof id !== "string" || id.length > 280 || id !== `${plan.variant}:${transition.sourceCandidateKind}:${candidate}` || ids.has(id) || cut <= previousCut || cue > cut || (laneTurns && cue >= cut) || (cueDurationMs !== null && (cue >= cut || Math.abs(cut - cue - cueDurationMs) > 1e-6)) || cut > 86400000 || beat <= previousBeat || beat > Number.MAX_SAFE_INTEGER || !["section", "drop", "authored"].includes(String(transition.sourceCandidateKind))) throw gameplayError(code, "Expected unique chronological planner cuts");
      validateHeadingState(transition.state, index + 1);
      ids.add(id); cuts.push(cut); previousCut = cut; previousBeat = beat;
    }
    // Use only selected immutable events. Other-mode events outside Mixed's
    // selected segments are not demands made of this athlete.
    const segments = authoredModePlan?.segments ?? [{ events, configuration: { nextVariant: /** @type {DataRecord} */ (variant), nextFlowColliderSettings: flowColliderSettings, nextBoxingColliderSettings: boxingColliderSettings } }];
    for (const segment of segments) for (const event of segment.events) {
      const span = authoredEventSpan(event, segment.configuration);
      if (cuts.some((cut) => cut >= span.startMs && cut <= span.endMs)) throw gameplayError("authored_heading_cut_unsafe", "A heading cut intersects a selected event's full active or late-judgement span");
    }
    authoredHeadingPlan = plan;
    authoredHeadingCursor = headingCursorAt(timelinePositionMs);
    publish(null);
    return snapshot;
  }

  /** @param {number} positionMs */
  function headingCursorAt(positionMs) {
    let cursor = 0;
    const transitions = /** @type {readonly DataRecord[]} */ (authoredHeadingPlan?.transitions ?? []);
    while (cursor < transitions.length && positionMs >= Number(transitions[cursor].cutTimeMs)) cursor += 1;
    return cursor;
  }

  /** Clear coordinate-bearing history before any scoring at an incoming heading. @param {number} positionMs */
  function advanceAuthoredHeadingCut(positionMs) {
    const destination = headingCursorAt(positionMs);
    if (!authoredHeadingPlan || destination === authoredHeadingCursor) return;
    clearContinuousCollisionHistory();
    synchronizeKneeHandSequences(true);
    latestEvidence = null; lastEvidenceFrameId = null; lastEvidenceFrameFrozenTickId = null;
    consumedActions.clear(); consumedGuardPunchWindows.clear(); shadowConsumed.clear(); activeIds.clear(); activeEventIdsDirty = true;
    frameEquipmentPoses = new Map();
    authoredHeadingCursor = destination;
  }

  /** @param {number} positionMs */
  function authoredCursorAt(positionMs) {
    let cursor = 0;
    if (authoredModePlan) while (cursor + 1 < authoredModePlan.segments.length && positionMs >= authoredModePlan.segments[cursor + 1].startMs) cursor += 1;
    return cursor;
  }

  /** Restore immutable mode-local configuration; never recalibrate or clear earned truth. @param {number} cursor @param {boolean} [liveCut] */
  function selectAuthoredSegment(cursor, liveCut = false) {
    if (!authoredModePlan) return;
    const segment = authoredModePlan.segments[cursor];
    const configuration = segment.configuration;
    const switching = cursor !== authoredModeCursor;
    authoredModeCursor = cursor;
    variant = configuration.nextVariant;
    profileIdentity = configuration.nextProfileIdentity;
    scoringSettings = configuration.nextScoringSettings;
    flowColliderSettings = configuration.nextFlowColliderSettings;
    boxingColliderSettings = configuration.nextBoxingColliderSettings;
    kneeColliderSettings = configuration.nextKneeColliderSettings;
    obstaclesEnabled = configuration.nextObstaclesEnabled;
    shadowVariants = configuration.nextShadowVariants;
    events = segment.events;
    equipmentConfigIdentityValue = authoredEquipmentIdentities.get(String(variant.mode)) ?? null;
    // The HUD reads the incoming chart at the cut, before its first judgement.
    if (switching && (liveCut || partitions.size > 0)) commitPartition(scorePartition(variant, profileIdentity, scoringSettings));
    synchronizeKneeHandSequences(true);
  }

  /** Finalize deadlines only: an audio jump never supplies invented collision evidence. @param {number} positionMs */
  function advanceAuthoredCuts(positionMs) {
    if (!authoredModePlan) return;
    const destination = authoredCursorAt(positionMs);
    while (authoredModeCursor < destination) {
      timelinePositionMs = positionMs;
      if (productionJudgementEnabled()) {
        if (variant?.rulesetId === FLOW_COLLIDER_RULESET) finalizeColliderEvents();
        else if (isBoxingColliderRuleset(variant?.rulesetId)) { finalizeExpiredKneeHandSequences(); finalizeBoxingColliderEvents(); }
        else { const held = latestEvidence; latestEvidence = null; judgeLiveEvents(); latestEvidence = held; }
        const held = latestEvidence;
        latestEvidence = null;
        if (isBoxingColliderRuleset(variant?.rulesetId)) evaluateBoxingObstacles();
        else evaluateFlowObstacles();
        latestEvidence = held;
      }
      if (equipmentConfigIdentityValue !== null) authoredEquipmentIdentities.set(String(variant?.mode), equipmentConfigIdentityValue);
      clearContinuousCollisionHistory();
      latestEvidence = null; lastEvidenceFrameId = null; lastEvidenceFrameFrozenTickId = null;
      consumedActions.clear(); consumedGuardPunchWindows.clear(); shadowConsumed.clear(); activeIds.clear(); activeEventIdsDirty = true;
      frameEquipmentPoses = new Map();
      selectAuthoredSegment(authoredModeCursor + 1, true);
    }
  }

  /** Between-run presentation/tuning seam. Score-affecting changes are forbidden during a run. @param {unknown} value */
  function configureKneeColliderSettings(value) {
    assertConfigured();
    if (variant?.rulesetId !== BOXING_KNEE_RULESET || (state !== "idle" && state !== "calibrating" && state !== "completed")) throw gameplayError("knee_collider_settings_locked", "Knee settings require a configured knee variant between runs");
    const settings = normalizeKneeColliderSettings(value, variant);
    kneeColliderSettings = settings;
    // Existing event truth must use the same run settings when the next run starts.
    eventTruth = bindEventTruth(events, /** @type {string} */ (packageId), contentGeneration, variant, profileIdentity, scoringSettings, flowColliderSettings, boxingColliderSettings, kneeColliderSettings);
    publish(null);
    return settings;
  }

  /**
   * Replace live Boxer target heights atomically. The caller supplies the captured
   * average T-pose shoulder in judge/world Y (2.5 - 3 * normalizedShoulderY).
   * No scored event, collider identity, or historical outcome is rewritten.
   * @param {unknown} value
   */
  function setBoxingHeightTuning(value) {
    const record = requireRecord(value, "boxing_height_tuning_invalid");
    const hasSpacing = Object.hasOwn(record, "tierSpacingWorldUnits");
    const hasReach = Object.hasOwn(record, "rowReach");
    if ((hasSpacing && hasReach) || Reflect.ownKeys(record).length !== (hasSpacing || hasReach ? 3 : 2) || !("shoulderWorldY" in record) || !("offsets" in record)) throw gameplayError("boxing_height_tuning_invalid", "Expected shoulderWorldY, offsets and optional tierSpacingWorldUnits or rowReach only");
    let rowReach;
    if (hasReach) {
      const reach = requireRecord(record.rowReach, "boxing_height_tuning_invalid");
      try {
        // The existing contracts mapper validates the exact pair and its bounds.
        boxingColliderRowY(1, /** @type {{topRowReachWU:number,bottomRowReachWU:number}} */ (reach));
      } catch {
        throw gameplayError("boxing_height_tuning_invalid", "Invalid Boxing row reach pair");
      }
      rowReach = Object.freeze({ topRowReachWU: /** @type {number} */ (reach.topRowReachWU), bottomRowReachWU: /** @type {number} */ (reach.bottomRowReachWU) });
    }
    const spacing = hasSpacing ? record.tierSpacingWorldUnits : 0;
    if (typeof spacing !== "number" || !Number.isFinite(spacing) || spacing < 0 || spacing > 1) throw gameplayError("boxing_height_tuning_invalid", "Tier spacing must be finite world units in 0..1");
    const offsets = requireRecord(record.offsets, "boxing_height_tuning_invalid");
    const families = /** @type {const} */ (["straight", "hook", "uppercut", "guard", "knee"]);
    if (Reflect.ownKeys(offsets).length !== families.length || families.some((family) => !(family in offsets))) throw gameplayError("boxing_height_tuning_invalid", "Expected exactly five Boxing height offsets");
    if (typeof record.shoulderWorldY !== "number" || !Number.isFinite(record.shoulderWorldY) || record.shoulderWorldY < -0.5 || record.shoulderWorldY > 2.5) throw gameplayError("boxing_height_tuning_invalid", "Shoulder world Y must be a projected normalized shoulder height");
    /** @type {Record<"straight"|"hook"|"uppercut"|"guard"|"knee",number>} */
    const normalized = /** @type {Record<"straight"|"hook"|"uppercut"|"guard"|"knee",number>} */ ({ straight: 0, hook: 0, uppercut: 0, guard: 0, knee: 0 });
    for (const family of families) {
      const offset = offsets[family];
      if (typeof offset !== "number" || !Number.isFinite(offset) || offset < -4 || offset > 4 || !Number.isFinite(record.shoulderWorldY + offset)) throw gameplayError("boxing_height_tuning_invalid", "Boxing height offsets must be finite world units in -4..4");
      normalized[family] = Object.is(offset, -0) ? 0 : offset;
    }
    boxingHeightTuning = Object.freeze({ shoulderWorldY: record.shoulderWorldY, offsets: Object.freeze(normalized), ...(hasSpacing ? { tierSpacingWorldUnits: Object.is(spacing, -0) ? 0 : spacing } : {}), ...(rowReach === undefined ? {} : { rowReach }) });
  }

  /** @param {number} placement @param {"straight"|"hook"|"uppercut"|"guard"|"knee"} family @param {Readonly<{topRowReachWU:number,bottomRowReachWU:number}>} reach */
  function boxingTargetCenter(placement, family, reach) {
    const center = boxingColliderTargetCenter(placement, reach);
    return boxingHeightTuning === null ? center : Object.freeze({ x: center.x, y: boxingTargetHeightWorldY(placement, family, boxingHeightTuning) });
  }

  /**
   * Start or explicitly restart the configured session.
   * A missing request preserves the legacy normal-Play calibrating-state API.
   *
   * @param {number} atTimestampMs
   * @param {unknown} [request]
   */
  function requestStart(atTimestampMs, request) {
    assertConfigured();
    const explicit = request !== undefined;
    const nextPurpose = normalizeStartPurpose(request);
    if (recordedPlayReplay && nextPurpose !== "visual_test") throw gameplayError("recorded_play_replay_start_invalid", "Recorded Play replay requires visual_test; reconfigure or reset before starting Play");
    if (!explicit && state !== "calibrating") throw gameplayError("session_state_invalid", "Initial start requires the calibrating state");
    advanceTimestamp(atTimestampMs);
    if (explicit) {
      generation += 1;
      clearRunTruth();
      sessionPurpose = nextPurpose;
      sessionInputKind = isGameplaySessionStartRequest(request) ? request.input ?? "camera" : "camera";
      pauseReason = null;
      if (nextPurpose === "visual_test") {
        calibrationId = null;
        invalidatedCalibrationId = null;
        safetyReady = false;
        freshCalibrationRequired = true;
      } else {
        state = "calibrating";
        pauseReason = "calibration_required";
      }
    } else sessionPurpose = "play"; // implicit start after calibration keeps the run's input kind
    if (!hasRequiredLease()) {
      state = "paused_manual";
      pauseReason = "media_lease_unavailable";
      publish(null);
      return Object.freeze({ accepted: false, reason: "media_lease_unavailable" });
    }
    if (sessionPurpose === "visual_test") {
      state = "playing";
      pauseReason = null;
      publish(null);
      return Object.freeze({ accepted: true, reason: null });
    }
    if (!safetyReady || freshCalibrationRequired || calibrationId === null) {
      state = "calibrating";
      pauseReason = "calibration_required";
      publish(null);
      return Object.freeze({ accepted: false, reason: "calibration_required" });
    }
    beginCountdown("initial_start");
    return Object.freeze({ accepted: true, reason: null });
  }

  /** @param {number} atTimestampMs @param {string} [reason] */
  function pause(atTimestampMs, reason = "manual") {
    assertOpen();
    advanceTimestamp(atTimestampMs);
    if (state === "destroyed" || state === "completed") return snapshot;
    cancelCountdown();
    state = "paused_manual";
    pauseReason = boundedReason(reason);
    clearContinuousCollisionHistory();
    deactivateVisualTestInteraction();
    publish(null);
    return snapshot;
  }

  /** @param {number} atTimestampMs */
  function resume(atTimestampMs) {
    assertConfigured();
    if (state !== "paused_manual" && state !== "paused_tracking") throw gameplayError("session_state_invalid", "Resume requires a paused session");
    advanceTimestamp(atTimestampMs);
    clearContinuousCollisionHistory();
    if (!hasRequiredLease()) {
      state = "paused_manual";
      pauseReason = "media_lease_unavailable";
      publish(null);
      return Object.freeze({ accepted: false, reason: "media_lease_unavailable" });
    }
    if (sessionPurpose === "visual_test") {
      state = "playing";
      pauseReason = null;
      publish(null);
      return Object.freeze({ accepted: true, reason: null });
    }
    if (!safetyReady || freshCalibrationRequired || calibrationId === null) {
      state = freshCalibrationRequired ? "paused_tracking" : "calibrating";
      pauseReason = "calibration_required";
      publish(null);
      return Object.freeze({ accepted: false, reason: "calibration_required" });
    }
    beginCountdown(state === "paused_tracking" ? "tracking_resume" : "manual_resume");
    return Object.freeze({ accepted: true, reason: null });
  }

  /**
   * Advance deterministic state using one audio-clock and optional input sample.
   *
   * @param {{timestampMs: number, clock: unknown, input?: unknown, lease?: unknown, interaction?: unknown, equipmentPoses?: unknown}} frame
   */
  function advance(frame) {
    assertOpen();
    const safeFrame = requireDataRecordFields(frame, "advance_frame_invalid", ["timestampMs", "clock", "input", "lease", "interaction", "equipmentPoses"]);
    const nextTimestampMs = requireNonNegativeNumber(safeFrame.timestampMs, "timestamp_invalid");
    if (nextTimestampMs < timestampMs) throw gameplayError("timestamp_rollback", "Gameplay timestamps must not roll back");
    const clock = normalizeClock(safeFrame.clock);
    const nextLease = safeFrame.lease === undefined ? null : normalizeLeaseSnapshot(safeFrame.lease);
    const nextInput = safeFrame.input === undefined ? null : normalizeInputSnapshot(safeFrame.input);
    const nextInteraction = safeFrame.interaction === undefined ? null : normalizeVisualTestInteraction(safeFrame.interaction);
    const enteredState = state;
    const enteredAsCountdown = enteredState === "countdown";
    const previousTimelinePositionMs = timelinePositionMs;
    const interactionTransition = validateVisualTestInteractionFrame(nextInteraction, nextInput, clock, enteredState);
    const prospectiveCursor = enteredState === "playing" && clock.playing && clock.positionMs >= timelinePositionMs ? authoredCursorAt(clock.positionMs) : authoredModeCursor;
    const prospectiveVariant = authoredModePlan?.segments[prospectiveCursor].configuration.nextVariant ?? variant;
    const crossingHeadingCut = authoredHeadingPlan !== null && enteredState === "playing" && clock.playing && clock.positionMs >= timelinePositionMs && headingCursorAt(clock.positionMs) !== authoredHeadingCursor;
    const crossingAuthoredCut = authoredModePlan !== null && prospectiveCursor !== authoredModeCursor;
    const crossingCoordinateCut = crossingAuthoredCut || crossingHeadingCut;
    const prospectiveIdentity = crossingAuthoredCut ? authoredEquipmentIdentities.get(String(prospectiveVariant?.mode)) ?? null : equipmentConfigIdentityValue;
    const nextEquipmentPoses = validateEquipmentPoseFrame(safeFrame.equipmentPoses, nextInput, clock, nextTimestampMs, enteredState, nextInteraction, nextLease, prospectiveVariant, prospectiveIdentity, !crossingCoordinateCut, authoredModePlan?.segments[prospectiveCursor].events ?? events);
    const webcamAbsent = nextInput?.webcamTrackingAbsent === true;
    const nextColliderIdleFrame = !webcamAbsent && !crossingCoordinateCut && isIdleColliderPublication(nextInput, nextEquipmentPoses);
    timestampMs = nextTimestampMs;
    colliderIdleFrame = nextColliderIdleFrame;
    frameEquipmentPoses = new Map();
    if (nextLease !== null) leaseSnapshot = nextLease;
    if (nextInput !== null && (sessionPurpose === "play" || nextInteraction !== null)) commitInput(nextInput);
    if (sessionPurpose === "visual_test" && nextInteraction === null) deactivateVisualTestInteraction();
    enforceLease();
    enforceSafety();
    if (enteredAsCountdown && state === "countdown") advanceCountdown(clock);
    if (enteredState === "playing" && state === "playing") {
      if (!clock.playing) {
        // B1.2: complete when the TRACK ends (clock.ended) for every purpose,
        // not only visual_test. A `play` session previously fell to
        // paused_manual at track end; the song should finish at its true end.
        if (clock.ended) {
          advanceAuthoredHeadingCut(clock.positionMs);
          advanceAuthoredCuts(clock.positionMs);
          timelinePositionMs = clock.positionMs;
          if (productionJudgementEnabled()) finalizeExpiredKneeHandSequences();
          state = "completed";
          pauseReason = null;
          deactivateVisualTestInteraction();
        } else {
          state = "paused_manual";
          pauseReason = "audio_clock_not_playing";
          clearContinuousCollisionHistory();
          deactivateVisualTestInteraction();
        }
      } else if (clock.positionMs < previousTimelinePositionMs) {
        state = "paused_manual";
        pauseReason = "audio_clock_rollback";
        clearContinuousCollisionHistory();
        deactivateVisualTestInteraction();
      } else {
        advanceAuthoredHeadingCut(clock.positionMs);
        advanceAuthoredCuts(clock.positionMs);
        timelinePositionMs = clock.positionMs;
        if (crossingCoordinateCut && nextInput !== null) latestEvidence = /** @type {AeroGameplayEvidenceSnapshot | null} */ (nextInput.candidate);
        if (authoredModePlan && latestEvidence && latestEvidence.provenance !== "frozen" && clock.positionMs - (nextTimestampMs - latestEvidence.measurementTimestampMs) < authoredModePlan.segments[authoredModeCursor].startMs) latestEvidence = null;
        const headingStartMs = authoredHeadingCursor === 0 ? 0 : Number(/** @type {readonly DataRecord[]} */ (authoredHeadingPlan?.transitions ?? [])[authoredHeadingCursor - 1].cutTimeMs);
        if (authoredHeadingPlan && latestEvidence && latestEvidence.provenance !== "frozen" && clock.positionMs - (nextTimestampMs - latestEvidence.measurementTimestampMs) < headingStartMs) latestEvidence = null;
        if (nextInteraction !== null && state === "playing") activateVisualTestInteraction(nextInteraction, interactionTransition);
        if (productionJudgementEnabled()) {
          const handSequenceOnly = requiredEquipmentRoles().length === 2 && nextEquipmentPoses.size !== 2 && singletonKneeHandRole(timelinePositionMs) !== null;
          if (webcamAbsent) {
            const identity = lastInput?.webcamEquipmentConfigIdentity;
            if (equipmentConfigIdentityValue === null && isEquipmentConfigIdentity(identity)) equipmentConfigIdentityValue = identity.value;
          } else if (handSequenceOnly) {
            // This is not an OBB observation: do not create equipment or bridge ordinary sweep history.
            clearColliderSamples(); leftWristBaselineRequired = true; rightWristBaselineRequired = true;
            if (equipmentConfigIdentityValue === null && nextEquipmentPoses.size === 1) equipmentConfigIdentityValue = [...nextEquipmentPoses.values()][0].configIdentity.value;
          } else activateEquipmentPoses(nextEquipmentPoses);
          captureEvidenceForTimeline();
          // A paused mode change can retain a cancelled original action until
          // recovery. Its own immutable truth still owns finalization, not the new mode.
          if (kneeHandSequences.size > 0) evaluateKneeHandSequences();
          if (variant?.rulesetId === FLOW_COLLIDER_RULESET) {
            evaluateFlowColliderNotesAndBombs();
            evaluateFlowObstacles();
            applyPendingColliderHazards();
          } else if (isBoxingColliderRuleset(variant?.rulesetId)) {
            if (handSequenceOnly) finalizeBoxingColliderEvents();
            else evaluateBoxingColliderNotes();
            // B12 (0.0.58): boxing obstacle checkpoints (squat / weave_left /
            // weave_right) carry the SAME normalized nose geometry as Flow
            // obstacles; evaluate the nose–obstacle collision on the identical
            // Flow nose path so a real contact produces a
            // `obstacleOutcomes` entry (rulesetId boxing_collider_v1,
            // result "contact") the assembly's hazard-contact derivation can
            // read to set hazardContactActive (red edge vignette).
            if (!handSequenceOnly) evaluateBoxingObstacles();
          } else {
            evaluateFlowObstacles();
            judgeLiveEvents();
          }
          if (sessionPurpose === "play") judgeShadowEvents();
        }
      }
    } else if (liveEntry && sessionPurpose === "play" && enteredState !== "playing" && enteredState !== "countdown" && enteredState !== "completed") {
      // Live entry (radio): the station never pauses, so the non-judging ghost
      // preview follows the still-playing audio in calibration and both pauses.
      timelinePositionMs = clock.positionMs;
      // The song can also end during live calibration or a live pause.
      if (clock.ended && (state === "calibrating" || state === "paused_manual" || state === "paused_tracking")) {
        state = "completed";
        pauseReason = null;
        clearContinuousCollisionHistory();
        deactivateVisualTestInteraction();
      }
    } else if (enteredState !== "playing" && enteredState !== "countdown" && enteredState !== "paused_manual" && enteredState !== "paused_tracking" && state !== "paused_tracking") {
      timelinePositionMs = clock.positionMs;
    }
    publish(null);
    return snapshot;
  }

  /**
   * Synchronize an explicit paused seek from the authoritative audio clock.
   * Ordinary advance frames cannot move a manually paused timeline.
   *
   * @param {{timestampMs: number, clock: unknown}} frame
   */
  function synchronizePausedClock(frame) {
    assertConfigured();
    if (state !== "paused_manual" && state !== "completed") throw gameplayError("session_state_invalid", "Paused clock synchronization requires a manual pause or completed session");
    const safeFrame = requireDataRecordFields(frame, "paused_clock_frame_invalid", ["timestampMs", "clock"]);
    const nextTimestampMs = requireNonNegativeNumber(safeFrame.timestampMs, "timestamp_invalid");
    if (nextTimestampMs < timestampMs) throw gameplayError("timestamp_rollback", "Gameplay timestamps must not roll back");
    const clock = normalizeClock(safeFrame.clock);
    if (clock.playing) throw gameplayError("paused_clock_not_frozen", "Paused clock synchronization requires a stopped audio clock");
    timestampMs = nextTimestampMs;
    // A paused clock synchronization aligns the timeline to the held audio clock
    // WITHOUT discarding the accumulated run truth (score, combo, multiplier,
    // judgements). Delegating to seekTo would call clearRunTruth and reset the
    // score on every pause — the bug Derrick reported. Only the timeline
    // position and the seek-exclusion boundary are updated; the run state is
    // preserved so a resume continues from the same score.
    const positionMs = requireNonNegativeNumber(clock.positionMs, "seek_position_invalid");
    const wasCompleted = state === "completed";
    advanceAuthoredHeadingCut(positionMs);
    timelinePositionMs = positionMs;
    countdownTimelinePositionMs = positionMs;
    seekExcludedThroughMs = Math.max(seekExcludedThroughMs, positionMs);
    if (authoredModePlan) {
      if (equipmentConfigIdentityValue !== null) authoredEquipmentIdentities.set(String(variant?.mode), equipmentConfigIdentityValue);
      selectAuthoredSegment(authoredCursorAt(positionMs));
      clearContinuousCollisionHistory();
      latestEvidence = null; lastEvidenceFrameId = null; lastEvidenceFrameFrozenTickId = null;
      frameEquipmentPoses = new Map();
    }
    // A completed run becomes a manually paused seek (the transport can rewind
    // and restart). An already-paused run stays paused.
    if (wasCompleted) { state = "paused_manual"; pauseReason = "explicit_seek"; }
    publish(null);
    return snapshot;
  }

  /**
   * Radio live entry. When enabled, every countdown (initial start, manual
   * resume and tracking recovery) runs over the still-playing audio clock
   * instead of the frozen-audio countdown, and non-judging states follow the
   * moving clock (ghost preview). Disabled sessions keep the frozen countdown.
   * A station song that starts from its beginning may disable it for the
   * ordinary frozen gap countdown and enable it again once playing, so a later
   * pause or tracking loss re-enters live. Changes are refused mid-countdown;
   * reset() disables it.
   *
   * @param {boolean} enabled
   */
  function setLiveEntry(enabled) {
    assertOpen();
    if (typeof enabled !== "boolean") throw gameplayError("live_entry_invalid", "Live entry must be boolean");
    if (state === "countdown") throw gameplayError("live_entry_locked", "Live entry cannot change during a countdown");
    liveEntry = enabled;
    if (!enabled) joinWarmup = joinPending = false;
    liveGoPositionMs = null;
    publish(null);
    return snapshot;
  }

  /**
   * Join warm-up for a mid-song lobby join. While armed, notes that pass are
   * never judged (no miss, no combo break), bombs and obstacles neither collide
   * nor produce outcomes, and no join time is recorded. The first hit ends it;
   * an unfinished one survives a pause or tracking loss, and every later resume
   * countdown arms a new warm-up that leaves the join time alone.
   * setLiveEntry(false) and reset() clear it; changes are refused mid-countdown.
   *
   * @param {boolean} enabled
   */
  function setJoinWarmup(enabled) {
    assertOpen();
    if (typeof enabled !== "boolean") throw gameplayError("join_warmup_invalid", "Join warm-up must be boolean");
    if (state === "countdown") throw gameplayError("live_entry_locked", "Join warm-up cannot change during a countdown");
    joinPending = enabled;
    if (enabled) armWarmup(); else joinWarmup = false;
    publish(null);
    return snapshot;
  }

  /** Notes that pass are not judged and hazards do nothing until the next hit. */
  function armWarmup() {
    // A wall already hit is finalized now: once warm-up hazards are excluded it would never
    // reach its interval end, and Results would miss a contact the score already counts.
    const touched = [...obstacleStates].filter(([, tracker]) => tracker.contact.length > 0).map(([eventId]) => eventId);
    if (touched.length) (isBoxingColliderRuleset(variant?.rulesetId) ? finalizeBoxingObstacles : finalizeObstacles)(runEvents().filter((event) => touched.includes(String(event.eventId))), true);
    joinWarmup = true;
    // A contact already in flight must not stay published once hazards are off.
    previousNoseSample = null; occupiedObstacleIds.clear(); hazardContactSinceMs = null; hazardContactReleasedAtMs = null;
  }

  /**
   * Schedule the go position (song time, usually a beat) of the active live
   * countdown. Judging turns on at the first advance whose audio clock reaches
   * it, without moving the timeline or clearing run truth. Events due at or
   * before go + 500 ms are never judged and never become misses. Without a
   * call, go is three countdown steps after the countdown's first frame.
   *
   * @param {number} goPositionMs
   */
  function goLive(goPositionMs) {
    assertConfigured();
    const positionMs = requireNonNegativeNumber(goPositionMs, "live_go_position_invalid");
    if (positionMs > Number.MAX_SAFE_INTEGER) throw gameplayError("live_go_position_invalid", "Go position exceeds the safe gameplay range");
    if (!liveEntry || state !== "countdown") throw gameplayError("live_entry_state_invalid", "Go live requires an active live-entry countdown");
    liveGoPositionMs = positionMs;
    publish(null);
    return snapshot;
  }

  /**
   * Explicit clean scrub, including during active play. Past events are excluded
   * rather than retroactively judged; every accumulated run outcome is discarded.
   * The caller must seek the audio clock to the same position before the next frame.
   *
   * @param {number} targetMs
   */
  function seekTo(targetMs) {
    assertConfigured();
    const positionMs = requireNonNegativeNumber(targetMs, "seek_position_invalid");
    if (positionMs > Number.MAX_SAFE_INTEGER) throw gameplayError("seek_position_invalid", "Seek position exceeds the safe gameplay range");
    const previousState = state;
    const previousReason = pauseReason;
    const previousCalibrationId = calibrationId;
    const previousInvalidatedCalibrationId = invalidatedCalibrationId;
    const previousSafetyReady = safetyReady;
    const previousFreshCalibrationRequired = freshCalibrationRequired;
    const previousVisualTestEpoch = lastVisualTestInteractionEpoch;
    const previousEquipmentConfigIdentity = equipmentConfigIdentityValue;
    const previousAuthoredIdentities = new Map(authoredEquipmentIdentities);
    generation += 1;
    const previousRunHasPlayed = runHasPlayed;
    clearRunTruth();
    runHasPlayed = previousRunHasPlayed;
    timelinePositionMs = positionMs;
    authoredHeadingCursor = headingCursorAt(positionMs);
    countdownTimelinePositionMs = positionMs;
    seekExcludedThroughMs = positionMs;
    lastVisualTestInteractionEpoch = previousVisualTestEpoch;
    equipmentConfigIdentityValue = previousEquipmentConfigIdentity;
    if (authoredModePlan) {
      for (const [mode, identity] of previousAuthoredIdentities) authoredEquipmentIdentities.set(mode, identity);
      selectAuthoredSegment(authoredCursorAt(positionMs));
    }
    calibrationId = previousCalibrationId;
    invalidatedCalibrationId = previousInvalidatedCalibrationId;
    safetyReady = previousSafetyReady;
    freshCalibrationRequired = previousFreshCalibrationRequired;
    countdown = inactiveCountdown(timestampMs);
    countdownReason = null;
    // A seek from an active run remains active; a completed run becomes a
    // manually paused seek, as it does through synchronizePausedClock.
    state = previousState === "completed" || previousState === "countdown" ? "paused_manual" : previousState;
    pauseReason = previousState === "completed" || previousState === "countdown" ? "explicit_seek" : previousReason;
    clearContinuousCollisionHistory();
    // A frame at/after the destination must not synthesize misses for skipped
    // events. Backward seeks rebuild this boundary from the new position.
    const seekEvents = authoredModePlan ? authoredModePlan.segments.flatMap((segment) => segment.events) : events;
    for (const event of seekEvents) if (Number(event.centerTimestampMs) <= positionMs) visualTestExcludedEventIds.add(String(event.eventId));
    publish(null);
    return snapshot;
  }

  /**
   * Seek to a position and resume play immediately — no countdown, no
   * calibration re-run. Preserves the existing calibration + safety state
   * from the prior run. Used for rapid iteration / repeat playtesting after
   * a song completes.
   *
   * @param {number} targetMs
   */
  function seekAndPlay(targetMs) {
    seekTo(targetMs);
    if (state !== "paused_manual") return snapshot;
    if (!hasRequiredLease()) {
      state = "paused_manual";
      pauseReason = "media_lease_unavailable";
      publish(null);
      return snapshot;
    }
    if (!safetyReady || freshCalibrationRequired || calibrationId === null) {
      state = freshCalibrationRequired ? "paused_tracking" : "calibrating";
      pauseReason = "calibration_required";
      publish(null);
      return snapshot;
    }
    state = "playing";
    pauseReason = null;
    clearContinuousCollisionHistory();
    publish(null);
    return snapshot;
  }

  /** @param {GameplayContentConfiguration} configuration */
  function applyFutureContent(configuration) {
    assertConfigured();
    if (state === "playing" || state === "countdown") throw gameplayError("variant_swap_requires_pause", "Future variant swaps require a paused session");
    const source = requireRecord(configuration, "content_configuration_invalid", 1500000);
    const nextPackageId = requireString(source.packageId, "content_package_invalid");
    if (nextPackageId !== packageId) throw gameplayError("variant_swap_package_mismatch", "Future variant swaps must remain in the loaded package");
    const nextVariant = normalizeVariant(source.selectedVariant);
    const nextEvents = normalizeEvents(source.resolvedEvents, nextVariant);
    const nextProfileIdentity = source.profileIdentity === undefined ? profileIdentity : normalizeProfile(source.profileIdentity);
    const nextScoringSettings = source.scoringSettings === undefined ? scoringSettings : normalizeScoringSettings(source.scoringSettings);
    const nextFlowColliderSettings = source.flowColliderSettings === undefined && nextVariant.rulesetId === FLOW_COLLIDER_RULESET ? flowColliderSettings : normalizeFlowColliderSettings(source.flowColliderSettings, nextVariant);
    if (nextVariant.rulesetId === FLOW_COLLIDER_RULESET && flowColliderSettingsIdentity(nextFlowColliderSettings) !== flowColliderSettingsIdentity(flowColliderSettings)) throw gameplayError("flow_collider_settings_locked", "Flow Collider settings are locked for the complete run");
    const nextBoxingColliderSettings = source.boxingColliderSettings === undefined && isBoxingColliderRuleset(nextVariant.rulesetId) && isBoxingColliderRuleset(variant?.rulesetId) ? boxingColliderSettings : normalizeBoxingColliderSettings(source.boxingColliderSettings, nextVariant);
    if (isBoxingColliderRuleset(nextVariant.rulesetId) && isBoxingColliderRuleset(variant?.rulesetId) && boxingColliderSettingsIdentity(nextBoxingColliderSettings) !== boxingColliderSettingsIdentity(boxingColliderSettings)) throw gameplayError("boxing_collider_settings_locked", "Boxing Collider reach and guard settings are locked for the complete run");
    const nextKneeColliderSettings = source.kneeColliderSettings === undefined && nextVariant.rulesetId === BOXING_KNEE_RULESET && variant?.rulesetId === BOXING_KNEE_RULESET ? kneeColliderSettings : normalizeKneeColliderSettings(source.kneeColliderSettings, nextVariant);
    if (nextVariant.rulesetId === BOXING_KNEE_RULESET && variant?.rulesetId === BOXING_KNEE_RULESET && kneeColliderSettingsIdentity(nextKneeColliderSettings) !== kneeColliderSettingsIdentity(kneeColliderSettings)) throw gameplayError("knee_collider_settings_locked", "Knee Collider settings are locked for the complete run");
    if (source.obstaclesEnabled !== undefined && typeof source.obstaclesEnabled !== "boolean") throw gameplayError("content_configuration_invalid", "Obstacles enabled must be boolean");
    const nextObstaclesEnabled = source.obstaclesEnabled === undefined ? obstaclesEnabled : source.obstaclesEnabled;
    const nextShadowVariants = source.shadowVariants === undefined ? shadowVariants : normalizeShadowVariants(source.shadowVariants);
    // When the mode changes (flow ↔ boxing), the old-mode events are structurally
    // incompatible with the new mode's evaluation path. Do not preserve them,
    // except a begun timed knee's original reservation/reducer through recovery;
    // re-resolve the full beat content for the new mode. Same-mode variant swaps
    // (difficulty/modifier changes) still preserve past/judged/active events.
    const modeChanged = variant !== null && (variant.mode !== nextVariant.mode || isBoxingColliderRuleset(variant.rulesetId) && isBoxingColliderRuleset(nextVariant.rulesetId) && variant.rulesetId !== nextVariant.rulesetId);
    // A paused swap starts a fresh partition for its new events, as before live swaps existed.
    liveSwapScoreVariant = null;
    const preserve = new Map(events.filter((event) => shouldPreserveEvent(event) && (!modeChanged || event.variantId === nextVariant.variantId || begunKneeHandReservation(event))).map((event) => [String(event.eventId), event]));
    const lineage = new Set([...preserve.values()].flatMap((event) => lineageIds(event)));
    const merged = [...preserve.values()];
    const acceptedNextEvents = [];
    for (const event of nextEvents) {
      if (preserve.has(String(event.eventId))) continue;
      if (Number(event.centerTimestampMs) <= timelinePositionMs) continue;
      const eventLineage = lineageIds(event);
      if (eventLineage.some((id) => lineage.has(id))) continue;
      merged.push(event);
      acceptedNextEvents.push(event);
    }
    if (merged.length > 100000) throw gameplayError("content_events_invalid", "Future content merge exceeds the event limit");
    merged.sort(eventOrder);
    const nextContentGeneration = contentGeneration + 1;
    const nextEventTruth = new WeakMap();
    for (const event of preserve.values()) {
      const truth = eventTruth.get(event);
      if (!truth) throw gameplayError("event_truth_missing", "Preserved events require immutable content-generation truth");
      nextEventTruth.set(event, truth);
    }
    for (const event of acceptedNextEvents) nextEventTruth.set(event, makeEventTruth(nextPackageId, nextContentGeneration, nextVariant, nextProfileIdentity, nextScoringSettings, nextFlowColliderSettings, nextBoxingColliderSettings, nextKneeColliderSettings));
    events = Object.freeze(merged);
    const retainedJudgedIds = new Set(merged.filter((event) => judgedIds.has(String(event.eventId))).map((event) => String(event.eventId)));
    for (const eventId of flowSliceByEventId.keys()) if (!retainedJudgedIds.has(eventId)) flowSliceByEventId.delete(eventId);
    // A paused swap changes the remaining chart; its private near evidence is
    // never carried into another content generation, even for a retained ID.
    pendingFlowNearIds.clear(); rejectedFlowDirectionIds.clear();
    variant = nextVariant;
    contentGeneration = nextContentGeneration;
    eventTruth = nextEventTruth;
    profileIdentity = nextProfileIdentity;
    scoringSettings = nextScoringSettings;
    flowColliderSettings = nextFlowColliderSettings;
    boxingColliderSettings = nextBoxingColliderSettings;
    kneeColliderSettings = nextKneeColliderSettings;
    obstaclesEnabled = nextObstaclesEnabled;
    shadowVariants = nextShadowVariants;
    synchronizeKneeHandSequences();
    generation += 1;
    publish(null);
    return snapshot;
  }

  /**
   * Live difficulty swap to a sibling chart of the same song and mode while the
   * run continues (athlete-score plan section 3). Events before `switchAtMs`
   * stay exactly as they are, with their judgements, score and combo; the new
   * chart supplies every event at or after it. The new chart's events score into
   * the song's starting score partition, so score and combo carry over.
   *
   * Refused unless: the session is playing or paused; the new variant has the
   * same mode, ruleset and modifiers; any supplied collider/scoring settings are
   * identical to the run's; `switchAtMs` is at least one `spawnLeadMs` ahead of
   * the current timeline (no new-chart object would have to appear late); and
   * no judged or active event sits at or after `switchAtMs`.
   *
   * `resolvedEvents` may be the new chart alone or the content runtime's spliced
   * list: entries of other variants must be events this session already keeps
   * before `switchAtMs`, and are ignored. Incoming IDs that collide with a kept
   * ID are renamed `${eventId}~${chartId}` (the content runtime does the same).
   * Unlike the paused swap, lineage (`sourceEventIds`) is not de-duplicated:
   * sibling Boxing charts share source note IDs, and dropping them would lose
   * new-chart targets.
   *
   * The coordinator owns no spawn timing; the caller keeps the starting chart's
   * spawn distance for the whole song and passes its lead as `spawnLeadMs`.
   *
   * @param {{packageId: string, selectedVariant: unknown, resolvedEvents: readonly unknown[], switchAtMs: number, spawnLeadMs: number, flowColliderSettings?: unknown, boxingColliderSettings?: unknown, kneeColliderSettings?: unknown, scoringSettings?: unknown, profileIdentity?: unknown}} configuration
   */
  function applyLiveChartSwap(configuration) {
    assertConfigured();
    if (state !== "playing" && state !== "paused_manual" && state !== "paused_tracking") throw gameplayError("live_chart_swap_not_running", "Live chart swaps require a playing or paused run");
    const source = requireRecord(configuration, "content_configuration_invalid", 1500000);
    const nextPackageId = requireString(source.packageId, "content_package_invalid");
    const switchAtMs = Number(source.switchAtMs);
    const spawnLeadMs = Number(source.spawnLeadMs);
    if (typeof source.switchAtMs !== "number" || !Number.isFinite(switchAtMs) || switchAtMs < 0) throw gameplayError("live_chart_swap_invalid", "switchAtMs must be a finite nonnegative timeline position");
    if (typeof source.spawnLeadMs !== "number" || !Number.isFinite(spawnLeadMs) || spawnLeadMs <= 0) throw gameplayError("live_chart_swap_invalid", "spawnLeadMs must be finite and positive");
    if (switchAtMs < timelinePositionMs + spawnLeadMs) throw gameplayError("live_chart_swap_inside_lead_window", "The switch point must be at least one spawn lead time ahead of the timeline");
    const current = /** @type {DataRecord} */ (variant);
    const nextVariant = normalizeVariant(source.selectedVariant);
    if (nextVariant.variantId === current.variantId) throw gameplayError("live_chart_swap_same_chart", "Live chart swaps need a different sibling chart");
    if (nextVariant.mode !== current.mode || nextVariant.rulesetId !== current.rulesetId || nextVariant.recipeId !== current.recipeId || canonicalIds(nextVariant.modifierIds) !== canonicalIds(current.modifierIds)) throw gameplayError("live_chart_swap_variant_mismatch", "Live chart swaps keep the mode, ruleset and modifiers of the run");
    const settingsMismatch =
      (source.profileIdentity !== undefined && JSON.stringify(normalizeProfile(source.profileIdentity)) !== JSON.stringify(profileIdentity)) ||
      (source.scoringSettings !== undefined && scoreSettingsIdentity(normalizeScoringSettings(source.scoringSettings)) !== scoreSettingsIdentity(scoringSettings)) ||
      (source.flowColliderSettings !== undefined && current.rulesetId === FLOW_COLLIDER_RULESET && flowColliderSettingsIdentity(normalizeFlowColliderSettings(source.flowColliderSettings, nextVariant)) !== flowColliderSettingsIdentity(flowColliderSettings)) ||
      (source.boxingColliderSettings !== undefined && isBoxingColliderRuleset(current.rulesetId) && boxingColliderSettingsIdentity(normalizeBoxingColliderSettings(source.boxingColliderSettings, nextVariant)) !== boxingColliderSettingsIdentity(boxingColliderSettings)) ||
      (source.kneeColliderSettings !== undefined && current.rulesetId === BOXING_KNEE_RULESET && kneeColliderSettingsIdentity(normalizeKneeColliderSettings(source.kneeColliderSettings, nextVariant)) !== kneeColliderSettingsIdentity(kneeColliderSettings));
    if (settingsMismatch) throw gameplayError("live_chart_swap_settings_mismatch", "Live chart swaps require identical profile, scoring and collider settings");
    if ([...kneeHandSequences.values()].some(({ config }) => config.phases.prepareStartMs < switchAtMs && switchAtMs < config.phases.recoveryEndMs)) throw gameplayError("live_chart_swap_events_in_flight", "A live cut must not cross a knee hand reservation");
    const retained = events.filter((event) => Number(event.centerTimestampMs) < switchAtMs);
    const retainedIds = new Set(retained.map((event) => String(event.eventId)));
    if ([...judgedIds, ...activeIds].some((id) => !retainedIds.has(id))) throw gameplayError("live_chart_swap_events_in_flight", "Judged or active events lie at or after the switch point");
    if (!Array.isArray(source.resolvedEvents)) throw gameplayError("content_events_invalid", "Resolved events must be a bounded array");
    const own = [];
    for (const entry of source.resolvedEvents) {
      const record = requireRecord(entry, "content_event_invalid");
      if (record.variantId === undefined || record.variantId === nextVariant.variantId) { own.push(entry); continue; }
      if (!retainedIds.has(String(record.eventId))) throw gameplayError("live_chart_swap_events_mismatch", "Foreign events must be events this run keeps before the switch point");
    }
    const normalizedOwn = normalizeEvents(own, nextVariant);
    if (normalizedOwn.some((event) => {
      if (!isKneeHandAction(expectedAction(event))) return false;
      const { phases } = kneeHandConfiguration(event);
      return phases.prepareStartMs < switchAtMs && switchAtMs < phases.recoveryEndMs;
    })) throw gameplayError("live_chart_swap_events_in_flight", "A live cut must not cross an incoming knee hand reservation");
    const future = normalizedOwn.filter((event) => Number(event.centerTimestampMs) >= switchAtMs);
    const takenIds = new Set([...retainedIds, ...future.map((event) => String(event.eventId))]);
    const incoming = future.map((event) => retainedIds.has(String(event.eventId)) ? renameSplicedEvent(event, takenIds) : event);
    const merged = [...retained, ...incoming];
    if (merged.length > 100000) throw gameplayError("content_events_invalid", "Live chart swap exceeds the event limit");
    if (new Set(merged.map((event) => String(event.eventId))).size !== merged.length) throw gameplayError("event_id_duplicate", "Spliced event IDs must be unique");
    merged.sort(eventOrder);
    const scoreVariant = liveSwapScoreVariant ?? current;
    const nextContentGeneration = contentGeneration + 1;
    const nextEventTruth = new WeakMap();
    for (const event of retained) {
      const truth = eventTruth.get(event);
      if (!truth) throw gameplayError("event_truth_missing", "Kept events require immutable content-generation truth");
      nextEventTruth.set(event, truth);
    }
    const incomingTruth = Object.freeze({ ...makeEventTruth(nextPackageId, nextContentGeneration, nextVariant, profileIdentity, scoringSettings, flowColliderSettings, boxingColliderSettings, kneeColliderSettings), scoreVariant });
    for (const event of incoming) nextEventTruth.set(event, incomingTruth);
    chartSwaps.push(Object.freeze({ switchAtMs, timelinePositionMs, fromChartId: current.chartId, toChartId: nextVariant.chartId, toPackageId: nextPackageId, keptEvents: retained.length, incomingEvents: incoming.length }));
    chartSwapsDirty = true;
    events = Object.freeze(merged);
    liveSwapScoreVariant = scoreVariant;
    variant = nextVariant;
    contentGeneration = nextContentGeneration;
    eventTruth = nextEventTruth;
    synchronizeKneeHandSequences();
    generation += 1;
    publish(null);
    return snapshot;
  }

  /** @param {readonly string[]} ids */
  function setActiveEventIds(ids) {
    assertConfigured();
    const normalizedIds = requireStringArray(ids, "active_event_ids_invalid", 2048);
    if (new Set(normalizedIds).size !== normalizedIds.length) throw gameplayError("active_event_ids_invalid", "Active event IDs must be unique");
    const knownIds = new Set(events.map((event) => String(event.eventId)));
    if (normalizedIds.some((id) => !knownIds.has(id))) throw gameplayError("active_event_ids_invalid", "Active event IDs must belong to current content");
    activeIds = new Set(normalizedIds); activeEventIdsDirty = true;
    publish(null);
    return snapshot;
  }

  /** @param {unknown} value */
  function setLeaseSnapshot(value) {
    assertOpen();
    setLeaseSnapshotInternal(value);
    enforceLease();
    publish(null);
    return snapshot;
  }

  /** @param {number} atTimestampMs */
  function stop(atTimestampMs) {
    assertOpen();
    advanceTimestamp(atTimestampMs);
    cancelCountdown();
    state = "completed";
    pauseReason = null;
    clearContinuousCollisionHistory();
    deactivateVisualTestInteraction();
    publish(null);
    return snapshot;
  }

  /** @param {number} [atTimestampMs] */
  function reset(atTimestampMs = timestampMs) {
    assertOpen();
    advanceTimestamp(atTimestampMs);
    generation += 1;
    clearRunTruth();
    sessionPurpose = "play";
    sessionInputKind = "camera";
    recordedPlayReplay = false;
    liveEntry = false;
    joinWarmup = joinPending = false;
    hazardExcludedThroughMs = null;
    state = packageId === null ? "idle" : "calibrating";
    pauseReason = packageId === null ? null : "calibration_required";
    calibrationId = null;
    invalidatedCalibrationId = null;
    safetyReady = false;
    freshCalibrationRequired = true;
    publish(null);
    return snapshot;
  }

  /** @param {(value: DataRecord) => void} listener */
  function subscribe(listener) {
    assertOpen();
    if (typeof listener !== "function") throw gameplayError("listener_invalid", "Gameplay listener must be a function");
    listeners.add(listener);
    notify(listener);
    return () => listeners.delete(listener);
  }

  function destroy() {
    if (destroyed) return;
    generation += 1;
    destroyed = true;
    state = "destroyed";
    cancelCountdown();
    latestEvidence = null;
    lastInput = null;
    pendingFlowNearIds.clear(); rejectedFlowDirectionIds.clear(); clearColliderSamples(); cancelKneeHandSequences(); previousNoseSample = null; lastObstacleSourceIdentity = null; occupiedObstacleIds.clear(); hazardContactSinceMs = null; hazardContactReleasedAtMs = null; bombStates.clear();
    visualTestInteraction = null;
    frameEquipmentPoses = new Map();
    flowSliceByEventId.clear();
    kneeHandSequences.clear();
    pauseReason = null;
    publish(null);
    listeners.clear();
  }

  /**
   * Validate the authority against the state entered by this frame without mutating coordinator truth.
   * @param {VisualTestInteraction | null} interaction
   * @param {DataRecord | null} normalizedInput
   * @param {{positionMs:number,playing:boolean}} clock
   * @param {AeroGameplaySessionState} enteredState
   * @returns {boolean} true when this frame activates a new epoch
   */
  function validateVisualTestInteractionFrame(interaction, normalizedInput, clock, enteredState) {
    if (interaction === null) return false;
    if (sessionPurpose !== "visual_test") throw gameplayError("visual_test_interaction_invalid", "Visual Test interaction authority requires the visual_test purpose");
    if (variant?.rulesetId !== FLOW_COLLIDER_RULESET && !isBoxingColliderRuleset(variant?.rulesetId)) throw gameplayError("visual_test_interaction_invalid", "Visual Test production judgement requires a collider ruleset");
    if (enteredState !== "playing" || !clock.playing) throw gameplayError("visual_test_interaction_invalid", "Visual Test production judgement requires a playing timeline");
    if (normalizedInput === null || normalizedInput.candidate === null) throw gameplayError("visual_test_interaction_invalid", "Visual Test production judgement requires a strict input evidence snapshot");
    if (visualTestInteraction !== null && interaction.epoch === visualTestInteraction.epoch) {
      if (interaction.activationTimelineMs !== visualTestInteraction.activationTimelineMs) throw gameplayError("visual_test_interaction_invalid", "Visual Test interaction activation is immutable within an epoch");
      return false;
    }
    if (lastVisualTestInteractionEpoch !== null && interaction.epoch <= lastVisualTestInteractionEpoch) throw gameplayError("visual_test_interaction_invalid", "Visual Test interaction epochs must increase across transitions");
    if (interaction.activationTimelineMs !== clock.positionMs) throw gameplayError("visual_test_interaction_invalid", "A new Visual Test interaction epoch must activate at the authoritative timeline position");
    return true;
  }

  /** @param {VisualTestInteraction} interaction @param {boolean} transition */
  function activateVisualTestInteraction(interaction, transition) {
    if (!transition) return;
    clearContinuousCollisionHistory(true);
    if (!recordedPlayReplay) for (const event of events) if (Number(event.centerTimestampMs) <= interaction.activationTimelineMs) visualTestExcludedEventIds.add(String(event.eventId));
    visualTestInteraction = interaction;
    lastVisualTestInteractionEpoch = interaction.epoch;
  }

  function deactivateVisualTestInteraction() {
    if (visualTestInteraction === null) return;
    visualTestInteraction = null;
    clearContinuousCollisionHistory(true);
  }

  function productionJudgementEnabled() { return sessionPurpose === "play" || (sessionPurpose === "visual_test" && visualTestInteraction !== null); }
  /** @param {DataRecord} event */
  function productionEventEligible(event) { return !visualTestExcludedEventIds.has(String(event.eventId)) && !(joinWarmup && isHazardEvent(event)) && (sessionPurpose === "play" || (visualTestInteraction !== null && (recordedPlayReplay || Number(event.centerTimestampMs) > visualTestInteraction.activationTimelineMs))); }

  /** An explicit singleton reservation permits hand-trajectory-only input, never ordinary OBB scoring.
   * @param {number} songMs @param {readonly DataRecord[]} [sourceEvents] @returns {"left_wrist"|"right_wrist"|null}
   */
  function singletonKneeHandRole(songMs, sourceEvents = events) {
    if (sourceEvents === events && kneeHandSequences.size === 0) return null;
    const sequences = sourceEvents === events ? [...kneeHandSequences.values()] : sourceEvents.filter((event) => isKneeHandAction(expectedAction(event))).map((event) => ({ event, config: kneeHandConfiguration(event) }));
    const active = sequences.filter(({ event, config }) => Number(event.centerTimestampMs) > seekExcludedThroughMs && !(liveExcludedThroughMs !== null && config.phases.prepareStartMs <= liveExcludedThroughMs) && songMs >= config.phases.prepareStartMs && songMs < config.phases.recoveryEndMs);
    if (active.length === 0 || active.some(({ config }) => config.hands.length !== 1)) return null;
    const hands = new Set(active.map(({ config }) => config.hands[0]));
    if (hands.size !== 1) return null;
    return active[0].config.hands[0] === "left" ? "left_wrist" : "right_wrist";
  }

  /**
   * @param {unknown} value
   * @param {DataRecord | null} normalizedInput
   * @param {{positionMs:number,playing:boolean}} clock
   * @param {number} nextTimestampMs
   * @param {AeroGameplaySessionState} enteredState
   * @param {VisualTestInteraction | null} interaction
   * @param {DataRecord | null} nextLease
   * @param {DataRecord | null} [prospectiveVariant]
   * @param {string | null} [prospectiveIdentity]
   * @param {boolean} [allowIdlePublication]
   * @param {readonly DataRecord[]} [prospectiveEvents]
   * @returns {ReadonlyMap<string, AeroResolvedEquipmentPose>}
   */
  function validateEquipmentPoseFrame(value, normalizedInput, clock, nextTimestampMs, enteredState, interaction, nextLease, prospectiveVariant = variant, prospectiveIdentity = equipmentConfigIdentityValue, allowIdlePublication = true, prospectiveEvents = events) {
    const colliderRuleset = prospectiveVariant?.rulesetId === FLOW_COLLIDER_RULESET || isBoxingColliderRuleset(prospectiveVariant?.rulesetId);
    if (!colliderRuleset) {
      if (value !== undefined) throw gameplayError("equipment_poses_invalid", "Equipment poses are accepted only by collider rulesets");
      return new Map();
    }
    if (normalizedInput?.webcamTrackingAbsent === true) {
      if (value !== undefined) throw gameplayError("equipment_poses_invalid", "Absent Webcam frames cannot carry equipment poses");
      const identity = /** @type {DataRecord} */ (normalizedInput.input).webcamEquipmentConfigIdentity;
      if (prospectiveIdentity === null && enteredState === "playing" && clock.playing && identity === undefined) throw gameplayError("equipment_config_identity_missing", "Absent Webcam play needs the run equipment identity before its first pose");
      if (identity !== undefined && (!isEquipmentConfigIdentity(identity) || prospectiveIdentity !== null && identity.value !== prospectiveIdentity)) throw gameplayError("equipment_poses_invalid", "Invalid or changed Webcam equipment identity");
      return new Map();
    }
    const playSafetyPauseFrame = sessionPurpose === "play" && normalizedInput !== null && (normalizedInput.trackingPaused === true || normalizedInput.upstreamFreshRequired === true || normalizedInput.nextCalibrationId === null || (normalizedInput.readiness !== "ready" && normalizedInput.readiness !== "countdown"));
    const activelyEvaluating = enteredState === "playing" && clock.playing && clock.positionMs >= timelinePositionMs && (sessionPurpose === "play" || interaction !== null) && !playSafetyPauseFrame && hasRequiredLeaseSnapshot(nextLease ?? leaseSnapshot);
    const singletonRole = singletonKneeHandRole(clock.positionMs, prospectiveEvents);
    if (value === undefined) {
      if (allowIdlePublication && (isIdleColliderPublication(normalizedInput, new Map()) || requiredEquipmentRoles(prospectiveVariant).length === 2 && singletonRole !== null && normalizedInput?.candidate === null)) return new Map();
      if (activelyEvaluating) throw gameplayError("equipment_poses_invalid", "Active collider evaluation requires exact equipment poses");
      return new Map();
    }
    const copy = createdPoseCopies(value) ?? cloneGameplayData(value, "equipment_poses_invalid", 128);
    const requiredRoles = requiredEquipmentRoles(prospectiveVariant);
    const handSequenceOnly = requiredRoles.length === 2 && singletonRole !== null && Array.isArray(copy) && copy.length === 1;
    if (!Array.isArray(copy) || copy.length !== requiredRoles.length && !handSequenceOnly) throw gameplayError("equipment_poses_invalid", requiredRoles.length === 2 ? "Equipment poses require exactly one left and one right wrist pose, except the chosen wrist in a reserved singleton knee frame" : "Equipment poses must match the selected run's measured hand roles");
    const poses = new Map();
    for (const entry of copy) {
      if (!isResolvedEquipmentPose(entry)) throw gameplayError("equipment_poses_invalid", "Equipment pose does not satisfy the resolved pose contract");
      const pose = /** @type {AeroResolvedEquipmentPose} */ (entry);
      if (poses.has(pose.role)) throw gameplayError("equipment_poses_invalid", "Equipment pose roles must be unique");
      poses.set(pose.role, pose);
    }
    if (handSequenceOnly ? !poses.has(/** @type {string} */ (singletonRole)) : requiredRoles.some((role) => !poses.has(role))) throw gameplayError("equipment_poses_invalid", "Equipment poses require every selected hand role or the reserved singleton hand");
    if (!activelyEvaluating || (allowIdlePublication && isIdleColliderPublication(normalizedInput, poses))) return poses;
    if (normalizedInput === null || normalizedInput.candidate === null) throw gameplayError("equipment_poses_invalid", "Active collider equipment poses require current measured evidence");
    const expectedMode = prospectiveVariant?.mode;
    const inputRecord = /** @type {DataRecord} */ (normalizedInput.input);
    const evidenceRecord = /** @type {DataRecord} */ (normalizedInput.candidate);
    const identities = new Set();
    for (const [role, pose] of poses) {
      if (pose.mode !== expectedMode) throw gameplayError("equipment_poses_invalid", "Equipment pose mode must match the selected collider variant");
      const sample = measuredColliderSample(evidenceRecord, inputRecord, role, clock.positionMs, nextTimestampMs);
      // Calibrated pre-hysteresis loss is represented by the input's held
      // frozen evidence. It must pass the SAME pose/sample identity and anchor
      // checks as latched F4; never accept an arbitrary cached pose on loss.
      if (sample === null) throw gameplayError("equipment_poses_invalid", "Equipment pose requires a current valid measured wrist");
      if (!poseAnchorMatchesWrist(pose, sample)) throw gameplayError("equipment_poses_invalid", "Equipment pose anchor must match its measured wrist in judge space");
      identities.add(pose.configIdentity.value);
    }
    if (identities.size !== 1) throw gameplayError("equipment_poses_invalid", "Equipment pose roles must share one config identity");
    const identity = [...identities][0];
    if (prospectiveIdentity !== null && identity !== prospectiveIdentity) throw gameplayError("equipment_config_identity_locked", "Equipment config identity is locked for the complete run");
    return poses;
  }

  /**
   * Exact accepted repeats and temporary no-frame publications are idle clock
   * ticks, not stale observations to readmit or held geometry to score. Compare
   * validated cloned data, never raw caller fields. Changed payloads cannot use
   * this path; source/calibration and all lifecycle resets invalidate the cache.
   * @param {DataRecord | null} normalizedInput
   * @param {ReadonlyMap<string,AeroResolvedEquipmentPose>} poses
   */
  function isIdleColliderPublication(normalizedInput, poses) {
    const prior = lastColliderPublication;
    if (!prior || !normalizedInput || normalizedInput.trackingPaused === true || normalizedInput.upstreamFreshRequired === true || normalizedInput.nextCalibrationId !== prior.calibrationId || normalizedInput.nextCalibrationId !== calibrationId) return false;
    const input = /** @type {DataRecord} */ (normalizedInput.input);
    if (input.sourceIdentity !== prior.sourceIdentity) return false;
    const candidate = /** @type {DataRecord | null} */ (normalizedInput.candidate);
    // A different frame id or time already means different JSON: skip serialising fresh measurements.
    if (candidate !== null && (candidate.provenance !== "measured" || candidate.measuredSourceFrameId !== prior.evidence.measuredSourceFrameId || candidate.measurementTimestampMs !== prior.evidence.measurementTimestampMs || JSON.stringify(candidate) !== (prior.evidenceJson ??= JSON.stringify(prior.evidence)))) return false;
    // An explicitly absent measurement needs no equipment observation. Held
    // poses still need the accepted anchor/mode/config. Their valid rotation or
    // scale may evolve on render ticks, but cannot add evidence or score here.
    if (candidate === null && poses.size === 0) return true;
    return poses.size === requiredEquipmentRoles().length && [...poses].every(([role, pose]) => {
      const accepted = prior.poses.get(role);
      const sample = role === "left_wrist" ? previousLeftWristSample : previousRightWristSample;
      return accepted !== undefined && sample !== null && pose.mode === accepted.mode && pose.geometryIdentity === accepted.geometryIdentity && pose.configIdentity.value === accepted.configIdentity.value && poseAnchorMatchesWrist(pose, sample);
    });
  }

  function rememberColliderPublication() {
    if (latestEvidence?.provenance === "measured" && lastInput) lastColliderPublication = { sourceIdentity: String(lastInput.sourceIdentity), calibrationId: latestEvidence.calibrationId, evidence: latestEvidence, evidenceJson: null, poses: frameEquipmentPoses };
  }

  /** @param {ReadonlyMap<string, AeroResolvedEquipmentPose>} poses */
  function activateEquipmentPoses(poses) {
    if (colliderIdleFrame) return;
    if (variant?.rulesetId !== FLOW_COLLIDER_RULESET && !isBoxingColliderRuleset(variant?.rulesetId)) { frameEquipmentPoses = new Map(); return; }
    const requiredRoles = requiredEquipmentRoles();
    if (poses.size !== requiredRoles.length || requiredRoles.some((role) => !poses.has(role))) throw gameplayError("equipment_poses_invalid", "Collider evaluation requires exact selected-hand poses");
    frameEquipmentPoses = poses;
    if (equipmentConfigIdentityValue === null) equipmentConfigIdentityValue = /** @type {AeroResolvedEquipmentPose} */ (poses.get(requiredRoles[0])).configIdentity.value;
    if (authoredModePlan) authoredEquipmentIdentities.set(String(variant?.mode), equipmentConfigIdentityValue);
  }

  /** Only chart-bound chosen-hand runs can omit the inactive measured pose. @param {DataRecord | null} [selected] @returns {readonly ("left_wrist" | "right_wrist")[]} */
  function requiredEquipmentRoles(selected = variant) {
    if (selected?.modifierIds.includes("one_handed_left")) return leftWristRoles;
    if (selected?.modifierIds.includes("one_handed_right")) return rightWristRoles;
    return bothWristRoles;
  }

  /** @param {"left_wrist" | "right_wrist"} role */
  function equipmentPoseForRole(role) {
    const pose = frameEquipmentPoses.get(role);
    if (!pose) throw gameplayError("equipment_poses_invalid", "Collider equipment pose is unavailable");
    return pose;
  }

  /**
   * Webcam equipment has no depth: anchors sit on the hit plane (Z = 0). VR
   * runs (input "xr") carry the measured controller depth so punch reach and
   * the 3D saber count; it stays bounded to the visible track near the athlete.
   * @param {number} z
   */
  /** VR (input "xr") keeps the measured controller rotation: no reprojection, so resolved poses are cacheable. */
  function frameReprojector() { return sessionInputKind === "xr" ? undefined : reprojectEquipmentPose; }

  /**
   * VR Boxing punch check (input "xr" only). Around a contact the glove must move at least
   * xrPunchMinSpeedWuPerS (~1.1 m/s at a 0.38 m cell) and mostly along the punch: forward (-Z) for
   * straights, inward toward the body midline for hooks (share 0.4), upward for uppercuts. Velocity is taken over
   * +/-40 ms of the measured 3D pose history, at the contact or up to xrPunchLookbackMs before it:
   * a hook or uppercut that reaches the target late in its arc is already braking there (Quest
   * playtest: hooks never connected), but it was a fast, well-aimed punch just before. A glove held
   * still in the target never qualifies.
   * @param {string} action @param {ReadonlyArray<Readonly<{t:number,pose:AeroResolvedEquipmentPose}>>} history @param {number} contactMs
   */
  function xrPunchQualifies(action, history, contactMs) {
    for (let back = 0; back <= xrPunchLookbackMs; back += 40) if (xrPunchQualifiesAt(action, history, contactMs - back)) return true;
    return false;
  }
  /** @param {string} action @param {ReadonlyArray<Readonly<{t:number,pose:AeroResolvedEquipmentPose}>>} history @param {number} contactMs */
  function xrPunchQualifiesAt(action, history, contactMs) {
    if (history.length < 2) return false;
    const from = Math.max(history[0].t, contactMs - 40), to = Math.min(history[history.length - 1].t, contactMs + 40);
    if (!(to > from)) return false;
    const a = resolvePoseAnchorAt(history, from, punchFrom), b = resolvePoseAnchorAt(history, to, punchTo), dt = (to - from) / 1000;
    // A measured anchor is returned; an interpolated one is written into punchFrom/punchTo.
    const vx = ((b === undefined ? punchTo.sx : b.x) - (a === undefined ? punchFrom.sx : a.x)) / dt, vy = ((b === undefined ? punchTo.sy : b.y) - (a === undefined ? punchFrom.sy : a.y)) / dt, vz = ((b === undefined ? punchTo.sz : b.z) - (a === undefined ? punchFrom.sz : a.z)) / dt, speed = vectorLength3(vx, vy, vz);
    if (!(speed >= xrPunchMinSpeedWuPerS)) return false;
    const family = action.slice(0, action.indexOf("_")), side = action.endsWith("_left") ? "left" : "right";
    const along = family === "straight" ? -vz : family === "uppercut" ? vy : side === "left" ? vx : -vx;
    // 0.1.1 (m5ix.23): hooks are judged by direction only (own-side target, no start cell): the
    // inward component must reach boxingHookInwardShare (0.4) of the glove speed; forward motion is allowed.
    return along >= (family === "hook" ? xrHookInwardShare : xrPunchDirectionShare) * speed;
  }

  /**
   * A pose anchor must be its measured wrist (1e-6 WU, depth per anchorDepthAccepted). A webcam Flow
   * saber may instead declare the trusted grip slide (bwbkg): its anchor (the hilt end) sits at
   * wrist + flowSaberGripSlide x scale x blade axis, so the wrist reconstructed from the anchor must match
   * within the same tolerance. Scoring, sweeps and interpolation use the real (slid) anchor. VR is unchanged.
   * @param {AeroResolvedEquipmentPose} pose @param {ColliderSample} sample
   */
  function poseAnchorMatchesWrist(pose, sample) {
    const { x, y, z } = pose.anchor;
    if (Math.abs(x - sample.sx) <= equipmentPoseAnchorEpsilonWu && Math.abs(y - sample.sy) <= equipmentPoseAnchorEpsilonWu && anchorDepthAccepted(z)) return true;
    if (flowSaberGripSlide === 0 || pose.mode !== "flow" || sessionInputKind === "xr") return false;
    const q = pose.orientation, k = flowSaberGripSlide * pose.scale;
    // Pose orientation applied to the saber's local +X (the blade axis).
    const wx = x - k * (1 - 2 * (q.y * q.y + q.z * q.z)), wy = y - k * 2 * (q.x * q.y + q.w * q.z), wz = z - k * 2 * (q.x * q.z - q.w * q.y);
    return Math.abs(wx - sample.sx) <= equipmentPoseAnchorEpsilonWu && Math.abs(wy - sample.sy) <= equipmentPoseAnchorEpsilonWu && anchorDepthAccepted(wz);
  }

  function anchorDepthAccepted(z) { return sessionInputKind === "xr" ? Number.isFinite(z) && Math.abs(z) <= 4 : Math.abs(z) <= equipmentPoseAnchorEpsilonWu; }

  /** @param {unknown} value @returns {DataRecord} */
  function normalizeInputSnapshot(value) {
    // The VR builder's own frozen snapshot needs no copy; its fields are still checked below.
    const input = isBuiltGameplayInput(value) ? /** @type {DataRecord} */ (value) : requireRecord(value, "input_snapshot_invalid");
    // Already validated frozen clones inside `input`: only their shape is checked, not cloned again.
    const calibration = requireClonedRecord(input.calibration, "input_calibration_invalid");
    const tracking = requireClonedRecord(input.tracking, "input_tracking_invalid");
    const nextCalibrationId = calibration.calibrationId === null ? null : requireString(calibration.calibrationId, "calibration_id_invalid");
    const readiness = requireString(calibration.readiness, "input_calibration_invalid");
    if (!readinessStates.includes(/** @type {never} */ (readiness))) throw gameplayError("input_calibration_invalid", "Input readiness state is unsupported");
    if (typeof tracking.gameplayPaused !== "boolean" || typeof tracking.freshCalibrationRequired !== "boolean" || typeof input.countdownFrozen !== "boolean") throw gameplayError("input_tracking_invalid", "Input tracking safety fields must be boolean");
    const qualifications = normalizeStraightQualifications(input.straightQualifications ?? []);
    const candidate = input.latestEvidence;
    if (candidate !== null && candidate !== undefined) {
      if (!isGameplayEvidenceSnapshot(candidate)) throw gameplayError("input_evidence_invalid", "Input evidence does not satisfy the public contract");
      validateEvidenceIdentity(candidate);
      if (nextCalibrationId === null || candidate.calibrationId !== nextCalibrationId) throw gameplayError("input_evidence_invalid", "Input evidence must belong to the snapshot calibration");
    }
    const webcamTrackingAbsent = input.webcamTrackingAbsent === true && sessionPurpose === "play" && sessionInputKind === "camera" && nextCalibrationId !== null && readiness === "ready" && !tracking.gameplayPaused && !tracking.freshCalibrationRequired && !input.countdownFrozen;
    if (webcamTrackingAbsent && (candidate !== null || qualifications.length !== 0)) throw gameplayError("input_evidence_invalid", "Absent Webcam frames cannot carry scoring evidence");
    return Object.freeze({ webcamTrackingAbsent, input: Object.freeze({ ...input, straightQualifications: qualifications }), nextCalibrationId, readiness, trackingPaused: tracking.gameplayPaused || input.countdownFrozen, upstreamFreshRequired: tracking.freshCalibrationRequired, candidate: candidate ?? null });
  }

  /** @param {DataRecord} normalized */
  function commitInput(normalized) {
    const input = /** @type {DataRecord} */ (normalized.input);
    const nextCalibrationId = /** @type {string | null} */ (normalized.nextCalibrationId);
    const readiness = /** @type {string} */ (normalized.readiness);
    const trackingPaused = normalized.trackingPaused === true;
    lastInput = input;
    // The input service is the authoritative source for whether recalibration
    // is required. It distinguishes tracking losses (recoverable via partial
    // auto-recovery, same calibrationId) from source changes (full T-pose,
    // new calibrationId). The coordinator trusts the upstream signal rather
    // than re-deriving it from the calibrationId.
    // The upstream service is the authoritative source for whether recalibration
    // is required. Its flags say it directly; but a snapshot whose calibrationId
    // JUMPS generations while its readiness still demands calibration (a T-pose
    // hold in flight across the loss/reset window) implies fresh truth the flags
    // do not yet carry — treat it as such so the coordinator parks instead of
    // resuming on stale-generation evidence.
    freshCalibrationRequired = normalized.upstreamFreshRequired === true || (nextCalibrationId !== null && nextCalibrationId !== calibrationId && readiness !== "countdown" && readiness !== "ready") || nextCalibrationId === null;
    // A commit that publishes RECOVERED truth (fresh cleared, readiness
    // countdown/ready) on a calibration generation different from the one the
    // invalidation latched to is authoritative recovery: the player completed a
    // genuinely new T-pose after the tracking loss, so the latch releases NOW.
    // Without this the guard below can never lift — fresh=true forces
    // safetyReady=false until the first scored frame of the NEW run, which
    // cannot arrive while the session stays paused — and the recovery parks in
    // paused_tracking forever (the D1 mobile-menu + shell-matrix seam reds).
    const recoveredInvalidation = !freshCalibrationRequired && (readiness === "countdown" || readiness === "ready") && nextCalibrationId !== null && invalidatedCalibrationId !== null && nextCalibrationId !== invalidatedCalibrationId;
    if (recoveredInvalidation) invalidatedCalibrationId = null;
    safetyReady = (readiness === "ready" || readiness === "countdown") && !trackingPaused && !freshCalibrationRequired;
    if (nextCalibrationId !== calibrationId) {
      const priorCalibrationId = calibrationId;
      calibrationId = nextCalibrationId;
      latestEvidence = null;
      lastEvidenceFrameId = null;
      lastEvidenceFrameFrozenTickId = null;
      clearContinuousCollisionHistory(priorCalibrationId !== null);
    }
    if (safetyReady && invalidatedCalibrationId !== null && nextCalibrationId !== invalidatedCalibrationId) invalidatedCalibrationId = null;
    if (normalized.webcamTrackingAbsent === true) {
      // Unlike an idle render tick, an explicit gap ends all continuous contact.
      latestEvidence = null;
      clearContinuousCollisionHistory();
    } else if (normalized.candidate !== null) latestEvidence = /** @type {AeroGameplayEvidenceSnapshot} */ (normalized.candidate);
  }

  function captureEvidenceForTimeline() {
    if (!latestEvidence || latestEvidence.measuredSourceFrameId === lastEvidenceFrameId) return;
    latestEvidenceTimelineMs = timelinePositionMs;
  }

  function enforceSafety() {
    if (sessionPurpose === "visual_test") return;
    if (state === "playing" || state === "countdown" || state === "paused_manual") {
      // commitInput already ran for THIS advance: these branches evaluate the
      // current input's truth. Tracking safety takes precedence over a manual
      // pause so closing the menu while recalibration is required restores the
      // tracking pause/cue rather than preserving stale paused_manual truth.
      if (!safetyReady || freshCalibrationRequired) enterTrackingPause();
    } else if (state === "paused_tracking" && safetyReady && !freshCalibrationRequired && calibrationId !== null) {
      // commitInput ran for THIS advance, so safetyReady/freshCalibrationRequired/
      // calibrationId are the CURRENT input's truth (byte-identical to the original
      // D1 guard, which already evaluated post-commit values): once upstream
      // publishes recovered truth the tracking_resume countdown starts from this
      // frame instead of waiting for an unreachable scored frame.
      beginCountdown("tracking_resume");
    } else if (state === "calibrating" && safetyReady && calibrationId !== null) {
      pauseReason = null;
    }
  }

  function enterTrackingPause() {
    if (invalidatedCalibrationId === null && calibrationId !== null) invalidatedCalibrationId = calibrationId;
    cancelCountdown();
    state = "paused_tracking";
    pauseReason = "tracking_lost_recalibration_required";
    latestEvidence = null;
    lastEvidenceFrameId = null;
    lastEvidenceFrameFrozenTickId = null;
    freshCalibrationRequired = true;
    safetyReady = false;
    clearContinuousCollisionHistory();
  }

  /** @param {DataRecord | null} candidate */
  function hasRequiredLeaseSnapshot(candidate) {
    if (!candidate || !instanceId) return true;
    return candidate.ownerInstanceId === instanceId && candidate.state === "owned" && Array.isArray(candidate.resources) && candidate.resources.includes("audio") && (sessionPurpose === "visual_test" || sessionInputKind === "xr" || sessionInputKind === "pointer" || candidate.resources.includes("camera"));
  }
  function hasRequiredLease() { return hasRequiredLeaseSnapshot(leaseSnapshot); }

  function enforceLease() {
    if (hasRequiredLease()) return;
    if (state === "playing" || state === "countdown") {
      cancelCountdown();
      state = "paused_manual";
      pauseReason = "media_lease_unavailable";
      clearContinuousCollisionHistory();
      deactivateVisualTestInteraction();
    }
  }

  /** @param {unknown} value */
  function setLeaseSnapshotInternal(value) {
    leaseSnapshot = normalizeLeaseSnapshot(value);
  }

  /** @param {AeroCountdownReason} reason */
  function beginCountdown(reason) {
    // Every resume of a run that has played (manual or after tracking loss), live or frozen-audio, warms up until the next hit.
    if (runHasPlayed && sessionPurpose === "play") armWarmup();
    state = "countdown";
    pauseReason = null;
    countdownReason = reason;
    countdownStepStartedAtMs = timestampMs;
    countdownTimelinePositionMs = timelinePositionMs;
    liveGoPositionMs = null;
    countdown = liveEntry ? liveCountdownSnapshot("three", reason, 3) : countdownSnapshot("three", reason, 3, timestampMs, calibrationId);
    publish(null);
  }

  /** @param {{positionMs: number, playing: boolean, ended: boolean}} clock */
  function advanceCountdown(clock) {
    if (liveEntry) { advanceLiveCountdown(clock); return; }
    if (clock.playing || clock.positionMs !== countdownTimelinePositionMs) {
      timelinePositionMs = countdownTimelinePositionMs;
      cancelCountdown();
      state = "paused_manual";
      pauseReason = "countdown_audio_not_frozen";
      clearContinuousCollisionHistory();
      return;
    }
    if (timestampMs - countdownStepStartedAtMs < countdownStepMs) {
      countdown = countdownSnapshot(countdown.state, countdownReason, countdown.value, timestampMs, calibrationId);
      return;
    }
    countdownStepStartedAtMs = timestampMs;
    if (countdown.state === "three") countdown = countdownSnapshot("two", countdownReason, 2, timestampMs, calibrationId);
    else if (countdown.state === "two") countdown = countdownSnapshot("one", countdownReason, 1, timestampMs, calibrationId);
    else {
      countdown = countdownSnapshot("complete", countdownReason, null, timestampMs, calibrationId);
      state = "playing";
      pauseReason = null;
      runHasPlayed = true;
    }
  }

  /**
   * Live entry (radio): the 3-2-1 is timed in song time over still-playing
   * audio. The timeline follows the clock; nothing is judged until go.
   *
   * @param {{positionMs: number, playing: boolean, ended: boolean}} clock
   */
  function advanceLiveCountdown(clock) {
    timelinePositionMs = clock.positionMs;
    countdownTimelinePositionMs = clock.positionMs;
    if (clock.ended) {
      cancelCountdown();
      state = "completed";
      pauseReason = null;
      return;
    }
    const goPositionMs = liveGoPositionMs ?? clock.positionMs + 3 * countdownStepMs;
    liveGoPositionMs = goPositionMs;
    const remainingMs = goPositionMs - clock.positionMs;
    if (remainingMs > 0) {
      const value = remainingMs > 2 * countdownStepMs ? 3 : remainingMs > countdownStepMs ? 2 : 1;
      countdown = liveCountdownSnapshot(value === 3 ? "three" : value === 2 ? "two" : "one", countdownReason, value);
      return;
    }
    enterLivePlay(goPositionMs, clock.positionMs);
  }

  /**
   * Turn judging on at the current position without seekTo: run truth and the
   * timeline stay; only the exclusion boundary moves forward. The boundary
   * comes from the scheduled go, even when the first frame at or past go is late.
   *
   * @param {number} goPositionMs Scheduled go (song time).
   * @param {number} positionMs Current audio clock position (already the timeline).
   */
  function enterLivePlay(goPositionMs, positionMs) {
    const boundaryMs = goPositionMs + LIVE_GO_GRACE_MS;
    advanceAuthoredHeadingCut(positionMs);
    if (authoredModePlan) {
      if (equipmentConfigIdentityValue !== null) authoredEquipmentIdentities.set(String(variant?.mode), equipmentConfigIdentityValue);
      selectAuthoredSegment(authoredCursorAt(positionMs));
      latestEvidence = null; lastEvidenceFrameId = null; lastEvidenceFrameFrozenTickId = null;
      frameEquipmentPoses = new Map();
    }
    // Notes, bombs and obstacles that start at or before the boundary are never
    // judged and never count as misses; an obstacle overlapping go cannot collide.
    excludeLiveThrough(boundaryMs);
    // During a join warm-up the athlete has not joined until the first hit.
    if (liveJoinedAtMs === null && !joinPending) liveJoinedAtMs = goPositionMs;
    countdown = liveCountdownSnapshot("complete", countdownReason, null);
    countdownReason = null;
    liveGoPositionMs = null;
    runHasPlayed = true;
    state = "playing";
    pauseReason = null;
    clearContinuousCollisionHistory();
  }

  /** Every event of the run, across all segments of an authored mode plan. @returns {readonly DataRecord[]} */
  function runEvents() { return authoredModePlan ? authoredModePlan.segments.flatMap((segment) => segment.events) : events; }

  /** Raise the live exclusion boundary. @param {number} boundaryMs */
  function excludeLiveThrough(boundaryMs) {
    seekExcludedThroughMs = Math.max(seekExcludedThroughMs, boundaryMs);
    liveExcludedThroughMs = Math.max(liveExcludedThroughMs ?? -1, boundaryMs);
    // Interval events (walls, squats, weaves) start at their center, so this also excludes them.
    // A knee hand sequence whose preparation is due by then could never be acquired: exclude it too.
    for (const event of runEvents()) if (Number(event.centerTimestampMs) <= boundaryMs || (isKneeHandAction(expectedAction(event)) && kneeHandConfiguration(event).phases.prepareStartMs <= boundaryMs)) visualTestExcludedEventIds.add(String(event.eventId));
  }

  /**
   * The first hit of a join or resume warm-up. Everything before the hit note stays
   * unjudged (notes sharing its time still count); hazards starting within the
   * grace after the current position stay uncollidable. The caller's frame
   * publishes the result.
   *
   * @param {DataRecord} event The note that was hit.
   */
  function endJoinWarmup(event) {
    const centerMs = Number(event.centerTimestampMs);
    let boundaryMs = -1;
    for (const other of runEvents()) { const otherMs = Number(other.centerTimestampMs); if (otherMs < centerMs && otherMs > boundaryMs) boundaryMs = otherMs; }
    if (boundaryMs >= 0) excludeLiveThrough(boundaryMs);
    hazardExcludedThroughMs = timelinePositionMs + LIVE_GO_GRACE_MS;
    for (const other of runEvents()) if (isHazardEvent(other) && Number(other.centerTimestampMs) <= hazardExcludedThroughMs) visualTestExcludedEventIds.add(String(other.eventId));
    if (joinPending && liveJoinedAtMs === null) liveJoinedAtMs = Math.min(centerMs, timelinePositionMs);
    joinWarmup = joinPending = false;
  }

  /** Present for any run, live or not, while warming up and after the hit that ended a warm-up.
   * The renderer draws an armed warm-up translucent, and keeps the excluded events translucent. */
  function warmupSnapshot() {
    return Object.freeze({ schema: "aerobeat/warmup_snapshot", version: 1, armed: joinWarmup, excludedThroughMs: liveExcludedThroughMs, hazardExcludedThroughMs });
  }

  /** @param {"three" | "two" | "one" | "complete"} countdownState @param {AeroCountdownReason | null} reason @param {number | null} value */
  function liveCountdownSnapshot(countdownState, reason, value) {
    return Object.freeze({ ...countdownSnapshot(countdownState, reason, value, timestampMs, calibrationId), gameplayTimeFrozen: false });
  }

  function liveEntrySnapshot() {
    const preview = liveEntry && (state === "calibrating" || state === "countdown" || state === "paused_manual" || state === "paused_tracking");
    return Object.freeze({ schema: "aerobeat/live_entry_snapshot", version: 1, preview, goPositionMs: state === "countdown" ? liveGoPositionMs : null, joinedAtMs: liveJoinedAtMs, excludedThroughMs: liveExcludedThroughMs, ...(joinPending ? { warmup: true } : {}), ...(hazardExcludedThroughMs === null ? {} : { hazardExcludedThroughMs }) });
  }

  function cancelCountdown() {
    liveGoPositionMs = null;
    if (countdown.state !== "inactive" && countdown.state !== "complete") {
      countdown = countdownSnapshot("cancelled", countdownReason, null, timestampMs, calibrationId);
    } else countdown = inactiveCountdown(timestampMs);
    countdownReason = null;
  }

  /** First index of the time-sorted chart whose centre is at or after `ms`. @param {number} ms */
  function firstEventIndexAtOrAfter(ms) {
    let low = 0, high = events.length;
    while (low < high) { const mid = (low + high) >> 1; if (Number(events[mid].centerTimestampMs) < ms) low = mid + 1; else high = mid; }
    return low;
  }

  /** Never actionable again for the note finalize loops or the bomb tracker. @param {DataRecord} event */
  function colliderEventSettled(event) {
    const eventId = String(event.eventId);
    if (visualTestExcludedEventIds.has(eventId)) return true;
    if (variant?.rulesetId === FLOW_COLLIDER_RULESET) {
      if (event.type === "bomb") return bombOutcomeIds.has(eventId);
      return event.type !== "note" && event.type !== "arc" && event.type !== "burst" || judgedIds.has(eventId);
    }
    if (judgedIds.has(eventId)) return true;
    const action = expectedAction(event);
    return action === "squat" || action === "weave_left" || action === "weave_right" || isKneeHandAction(action);
  }

  /** Advance past the settled prefix of the current chart. A cursor belongs to one chart array
   * and ruleset family, and is dropped with the run truth. */
  function colliderCursor() {
    const family = variant?.rulesetId === FLOW_COLLIDER_RULESET ? "flow" : "boxing";
    let cursor = colliderCursors.get(events);
    if (!cursor || cursor.family !== family) { cursor = { family, index: 0 }; colliderCursors.set(events, cursor); }
    while (cursor.index < events.length && colliderEventSettled(events[cursor.index])) cursor.index += 1;
    return cursor.index;
  }

  /** Obstacles of the current chart, in chart order. @param {boolean} boxing */
  function chartObstacles(boxing) {
    let lists = obstacleLists.get(events);
    if (!lists) { lists = {}; obstacleLists.set(events, lists); }
    const key = boxing ? "boxing" : "flow";
    let list = lists[key];
    if (!list) {
      const items = events.filter((event) => boxing ? event.type === "squat" || event.type === "weave_left" || event.type === "weave_right" : event.type === "obstacle");
      // A complete interval starts at its centre. A direct event missing either end is judged at once.
      list = lists[key] = { items, timed: items.every((event) => Number(event.intervalStartTimestampMs) === Number(event.centerTimestampMs) && Number.isFinite(Number(event.intervalEndTimestampMs))), index: 0 };
    }
    return list;
  }

  /** Unfinalized obstacles that can matter at the current position, or null when none remain at all.
   * Future obstacles cannot be touched or covered, so only their existence is reported. @param {boolean} boxing */
  function pendingObstacles(boxing) {
    const list = chartObstacles(boxing), items = list.items;
    while (list.index < items.length) {
      const eventId = String(items[list.index].eventId);
      if (!(visualTestExcludedEventIds.has(eventId) || obstacleOutcomeIds.has(eventId) || !boxing && finalizedObstacleIds.has(eventId))) break;
      list.index += 1;
    }
    let found = false;
    /** @type {DataRecord[]} */ const near = [];
    for (let index = list.index; index < items.length; index += 1) {
      const event = items[index], eventId = String(event.eventId);
      if (!productionEventEligible(event) || obstacleOutcomeIds.has(eventId) || !boxing && finalizedObstacleIds.has(eventId)) continue;
      found = true;
      if (list.timed && Number(event.centerTimestampMs) > timelinePositionMs) break;
      near.push(event);
    }
    return found ? near : null;
  }

  function evaluateFlowObstacles() {
    if (!variant || variant.mode !== "flow" || !obstaclesEnabled || !productionJudgementEnabled() || variant.modifierIds.includes("no_obstacles") || variant.modifierIds.includes("obstacle_visual_only")) return;
    // kpxg (0.0.61): flow walls finalize into `hazardOutcomes` (kind "wall"),
    // never `obstacleOutcomes`, so the `obstacleOutcomes` scan alone let every
    // expired wall re-finalize every tick. Exclude finalized wall ids via the
    // O(1) `finalizedObstacleIds` Set so each wall finalizes exactly once.
    const obstacles = pendingObstacles(false);
    if (obstacles === null) return;
    /** @type {NoseSample | null} */
    const sample = latestEvidence ? measuredNoseSample(/** @type {DataRecord} */ (latestEvidence), timelinePositionMs, timestampMs) : null;
    /* F4 (0.0.60): frozen frames hold the last measured nose position, so the
       held timestamp deliberately ages past the 150ms freshness window while
       tracking is frozen. Exempt frozen frames from the freshness check (the
       held pose is scored at the current song position); measured frames keep
       the exact current gate. */
    const isFrozen = latestEvidence?.provenance === "frozen";
    if (!sample || sample.calibrationId !== calibrationId || !lastInput || (variant.rulesetId === FLOW_COLLIDER_RULESET && (typeof lastInput.sourceIdentity !== "string" || (!isFrozen && timestampMs - sample.measurementTimestampMs >= maximumColliderSampleFreshnessMs)))) { previousNoseSample = null; lastObstacleSourceIdentity = null; occupiedObstacleIds.clear(); releaseHazardContact(timelinePositionMs); finalizeObstacles(obstacles); return; }
    if (variant.rulesetId === FLOW_COLLIDER_RULESET && lastObstacleSourceIdentity !== null && lastObstacleSourceIdentity !== lastInput.sourceIdentity) { previousNoseSample = null; occupiedObstacleIds.clear(); releaseHazardContact(timelinePositionMs); lastObstacleSourceIdentity = String(lastInput.sourceIdentity); finalizeObstacles(obstacles); return; }
    if (variant.rulesetId === FLOW_COLLIDER_RULESET) lastObstacleSourceIdentity = String(lastInput.sourceIdentity);
    const prior = previousNoseSample;
    /* F4 (0.0.60): a frozen frame re-publishes ONE held frame, repeating its
       sourceFrameId and measurementTimestampMs on every tick, so measured-frame
       identity would swallow every tick after the first. Frozen frames use
       (calibrationId, frozenTickId) as their per-tick identity: a strictly
       increasing frozenTickId is a NEW frame that proceeds to evaluation
       (contact can fire from the held nose); a repeated tick is an idempotent
       re-publish, and a lower tick is a new freeze episode that re-baselines
       without evaluating. Measured frames keep their exact current identity
       and monotonicity behavior. */
    const frozenTickId = isFrozen ? /** @type {number} */ (latestEvidence.frozenTickId) : null;
    const evidenceFrameId = frozenTickId === null ? sample.sourceFrameId : `frozen:${sample.calibrationId}:${frozenTickId}`;
    const priorFrozenTickId = lastEvidenceFrameFrozenTickId;
    if (evidenceFrameId === lastEvidenceFrameId) {
      const identicalRepeat = prior !== null && prior.sourceFrameId === sample.sourceFrameId && prior.calibrationId === sample.calibrationId && prior.measurementTimestampMs === sample.measurementTimestampMs && prior.sx === sample.sx && prior.sy === sample.sy;
      if (identicalRepeat) return;
      previousNoseSample = null;
      occupiedObstacleIds.clear();
      releaseHazardContact(timelinePositionMs);
      finalizeObstacles(obstacles);
      return;
    }
    lastEvidenceFrameId = evidenceFrameId;
    lastEvidenceFrameFrozenTickId = frozenTickId;
    latestEvidenceTimelineMs = sample.songTimeMs;
    if (variant.rulesetId === FLOW_COLLIDER_RULESET && noseBaselineRequired) { noseBaselineRequired = false; previousNoseSample = sample; previousNoseTimelineMs = timelinePositionMs; finalizeObstacles(obstacles); return; }
    if (frozenTickId !== null) {
      if (priorFrozenTickId !== null && frozenTickId < priorFrozenTickId) {
        previousNoseSample = null;
        occupiedObstacleIds.clear();
        releaseHazardContact(timelinePositionMs);
        finalizeObstacles(obstacles);
        return;
      }
      /* 69p6x: frozen evidence has age 0, so a newer frozenTickId on an unmoved song clock is a
         zero-length segment (no clip, so an occupied obstacle would exit). Hold instead: keep
         occupancy and contact, and adopt this tick as the baseline. */
      if (prior !== null && sample.songTimeMs === prior.songTimeMs) {
        previousNoseSample = sample; previousNoseTimelineMs = timelinePositionMs;
        return;
      }
    } else if (prior !== null && sample.measurementTimestampMs > prior.measurementTimestampMs && sample.songTimeMs <= prior.songTimeMs && timelinePositionMs >= previousNoseTimelineMs) {
      /* 69p6x: a newer measurement whose derived song time (timeline - measurement age) did not
         move forward while the session timeline did not go backward is a hold, not a rollback:
         the song clock did not move this frame, or the measurement age grew (webcam frame-age
         jitter). The derived drop is then age increase - timeline advance, so it never exceeds
         the age increase. Keep occupancy and contact and evaluate nothing. Adopt this sample as
         the baseline, clamped to the prior song time so the baseline never moves backward, so
         a republish of this same evidence matches the identical-repeat check (a stale baseline
         would release); the next advancing frame still covers the interval. */
      previousNoseSample = sample.songTimeMs === prior.songTimeMs ? sample : Object.freeze({ ...sample, songTimeMs: prior.songTimeMs }); previousNoseTimelineMs = timelinePositionMs;
      return;
    } else if (prior !== null && (sample.measurementTimestampMs <= prior.measurementTimestampMs || sample.songTimeMs <= prior.songTimeMs)) {
      previousNoseSample = null;
      occupiedObstacleIds.clear();
      releaseHazardContact(timelinePositionMs);
      finalizeObstacles(obstacles);
      return;
    }
    const continuous = prior !== null && prior.calibrationId === sample.calibrationId && sample.measurementTimestampMs - prior.measurementTimestampMs <= maximumObstacleSampleGapMs && sample.songTimeMs - prior.songTimeMs <= maximumObstacleSampleGapMs;
    if (prior !== null && !continuous) { occupiedObstacleIds.clear(); releaseHazardContact(timelinePositionMs); }
    /** @type {{timelineMs:number,kind:"enter"|"exit",eventId:string}[]} */ const boundaries = [];
    for (const obstacle of obstacles) {
      const eventId = String(obstacle.eventId);
      let tracker = obstacleStates.get(eventId) ?? { coverage: Object.freeze([]), contact: Object.freeze([]), firstContactTimelinePositionMs: null, contactEpisodeId: null, evidenceFrameId: null, calibrationId: null, consequenceApplied: false };
      if (continuous && prior) {
        const coverageStart = Math.max(prior.songTimeMs, Number(obstacle.intervalStartTimestampMs));
        const coverageEnd = Math.min(sample.songTimeMs, Number(obstacle.intervalEndTimestampMs));
        if (coverageStart <= coverageEnd) tracker = { ...tracker, coverage: addInterval(tracker.coverage, coverageStart, coverageEnd) };
        const contact = clipNoseSegment(obstacle, prior, sample);
        if (contact) {
          tracker = { ...tracker, contact: addInterval(tracker.contact, contact.startMs, contact.endMs), firstContactTimelinePositionMs: tracker.firstContactTimelinePositionMs ?? contact.startMs, evidenceFrameId: tracker.evidenceFrameId ?? sample.sourceFrameId, calibrationId: tracker.calibrationId ?? sample.calibrationId };
          const beganInside = pointContactsObstacle(obstacle, prior);
          const endedInside = pointContactsObstacle(obstacle, sample);
          if (!occupiedObstacleIds.has(eventId) && (!beganInside || contact.startMs >= prior.songTimeMs)) boundaries.push({ timelineMs: contact.startMs, kind: "enter", eventId });
          if (!endedInside) boundaries.push({ timelineMs: contact.endMs, kind: "exit", eventId });
        } else if (occupiedObstacleIds.has(eventId)) boundaries.push({ timelineMs: prior.songTimeMs, kind: "exit", eventId });
      } else if (pointContactsObstacle(obstacle, sample)) {
        tracker = { ...tracker, contact: addInterval(tracker.contact, sample.songTimeMs, sample.songTimeMs), firstContactTimelinePositionMs: tracker.firstContactTimelinePositionMs ?? sample.songTimeMs, evidenceFrameId: tracker.evidenceFrameId ?? sample.sourceFrameId, calibrationId: tracker.calibrationId ?? sample.calibrationId };
        // B12-squat (0.0.87) flow mirror: a first-ever discrete sample
        // (prior === null) SUSTAINS the contact (enter only) so the
        // during-collision state vignette pulses on that frame; a severed
        // discrete sample (prior !== null && !continuous) keeps the
        // enter+exit flash so the tracking stall ends the episode (the
        // pre-loop severing already cleared occupied + released, so the flash
        // nets to {active:false} exactly as before).
        if (prior === null) boundaries.push({ timelineMs: sample.songTimeMs, kind: "enter", eventId });
        else boundaries.push({ timelineMs: sample.songTimeMs, kind: "enter", eventId }, { timelineMs: sample.songTimeMs, kind: "exit", eventId });
      }
      obstacleStates.set(eventId, tracker);
    }
    processObstacleBoundaries(boundaries);
    previousNoseSample = sample; previousNoseTimelineMs = timelinePositionMs;
    finalizeObstacles(obstacles);
  }

  /**
   * B12 (0.0.58): boxing_collider_v1 nose–obstacle collision. Boxing obstacle
   * checkpoints (`squat` / `weave_left` / `weave_right`) carry the same
   * normalized `gameplayGeometry` / `gridMask` as Flow obstacles. This mirrors
   * `evaluateFlowObstacles` nose tracking (continuous segment clipping,
   * occupied-obstacle enter/exit boundaries, and `obstacleOutcomes` emission
   * for the selected Boxing ruleset). As in Flow, contact breaks the streak
   * without creating a note judgement. The current frame's sample is scored BEFORE expired
   * obstacles are finalized (flow-aligned ordering, see
   * evaluateFlowObstacles): a sample with songTimeMs >= intervalEnd extends
   * coverage to the interval end, so a fully covered safe pass finalizes as
   * "avoided" instead of "unevaluated_tracking" (htc8). Expired obstacles
   * still close out on every no-sample early-return path.
   */
  function evaluateBoxingObstacles() {
    if (!variant || variant.mode !== "boxing" || !isBoxingColliderRuleset(variant.rulesetId) || !obstaclesEnabled || !productionJudgementEnabled()) return;
    const obstacles = pendingObstacles(true);
    if (obstacles === null) return;
    /** @type {NoseSample | null} */
    const sample = latestEvidence ? measuredNoseSample(/** @type {DataRecord} */ (latestEvidence), timelinePositionMs, timestampMs) : null;
    if (!sample || sample.calibrationId !== calibrationId || !lastInput) { previousNoseSample = null; occupiedObstacleIds.clear(); releaseHazardContact(timelinePositionMs); finalizeBoxingObstacles(obstacles); return; }
    /* F4 (0.0.60): frozen frames use (calibrationId, frozenTickId) as their
       per-tick identity (see evaluateFlowObstacles / the Flow Colliders mirror
       in evaluateFlowColliderNotesAndBombs). A strictly increasing frozenTickId
       is a NEW frame that proceeds to evaluation (contact can fire from the
       held nose); a repeated tick is idempotent; a lower tick (new freeze
       episode) re-baselines without evaluating. Measured frames keep their
       exact current identity and monotonicity behavior. */
    const frozenTickId = latestEvidence?.provenance === "frozen" ? /** @type {number} */ (latestEvidence.frozenTickId) : null;
    const evidenceFrameId = frozenTickId === null ? sample.sourceFrameId : `frozen:${sample.calibrationId}:${frozenTickId}`;
    const priorFrozenTickId = lastEvidenceFrameFrozenTickId;
    const prior = previousNoseSample;
    if (evidenceFrameId === lastEvidenceFrameId) {
      const identicalRepeat = prior !== null && prior.sourceFrameId === sample.sourceFrameId && prior.calibrationId === sample.calibrationId && prior.measurementTimestampMs === sample.measurementTimestampMs && prior.sx === sample.sx && prior.sy === sample.sy;
      if (identicalRepeat) return;
      previousNoseSample = null;
      occupiedObstacleIds.clear();
      releaseHazardContact(timelinePositionMs);
      finalizeBoxingObstacles(obstacles);
      return;
    }
    lastEvidenceFrameId = evidenceFrameId;
    lastEvidenceFrameFrozenTickId = frozenTickId;
    latestEvidenceTimelineMs = sample.songTimeMs;
    if (noseBaselineRequired) { noseBaselineRequired = false; previousNoseSample = sample; previousNoseTimelineMs = timelinePositionMs; finalizeBoxingObstacles(obstacles); return; }
    if (frozenTickId !== null) {
      if (priorFrozenTickId !== null && frozenTickId < priorFrozenTickId) {
        previousNoseSample = null;
        occupiedObstacleIds.clear();
        releaseHazardContact(timelinePositionMs);
        finalizeBoxingObstacles(obstacles);
        return;
      }
      /* 69p6x: frozen evidence has age 0, so a newer frozenTickId on an unmoved song clock is a
         zero-length segment (no clip, so an occupied obstacle would exit). Hold instead: keep
         occupancy and contact, and adopt this tick as the baseline. */
      if (prior !== null && sample.songTimeMs === prior.songTimeMs) {
        previousNoseSample = sample; previousNoseTimelineMs = timelinePositionMs;
        return;
      }
    } else if (prior !== null && sample.measurementTimestampMs > prior.measurementTimestampMs && sample.songTimeMs <= prior.songTimeMs && timelinePositionMs >= previousNoseTimelineMs) {
      /* 69p6x: a newer measurement whose derived song time (timeline - measurement age) did not
         move forward while the session timeline did not go backward is a hold, not a rollback:
         the song clock did not move this frame, or the measurement age grew (webcam frame-age
         jitter). The derived drop is then age increase - timeline advance, so it never exceeds
         the age increase. Keep occupancy and contact and evaluate nothing. Adopt this sample as
         the baseline, clamped to the prior song time so the baseline never moves backward, so
         a republish of this same evidence matches the identical-repeat check (a stale baseline
         would release); the next advancing frame still covers the interval. */
      previousNoseSample = sample.songTimeMs === prior.songTimeMs ? sample : Object.freeze({ ...sample, songTimeMs: prior.songTimeMs }); previousNoseTimelineMs = timelinePositionMs;
      return;
    } else if (prior !== null && (sample.measurementTimestampMs <= prior.measurementTimestampMs || sample.songTimeMs <= prior.songTimeMs)) {
      previousNoseSample = null;
      occupiedObstacleIds.clear();
      releaseHazardContact(timelinePositionMs);
      finalizeBoxingObstacles(obstacles);
      return;
    }
    const continuous = prior !== null && prior.calibrationId === sample.calibrationId && sample.measurementTimestampMs - prior.measurementTimestampMs <= maximumObstacleSampleGapMs && sample.songTimeMs - prior.songTimeMs <= maximumObstacleSampleGapMs;
    if (prior !== null && !continuous) { occupiedObstacleIds.clear(); releaseHazardContact(timelinePositionMs); }
    /** @type {{timelineMs:number,kind:"enter"|"exit",eventId:string}[]} */ const boundaries = [];
    for (const obstacle of obstacles) {
      const eventId = String(obstacle.eventId);
      let tracker = obstacleStates.get(eventId) ?? { coverage: Object.freeze([]), contact: Object.freeze([]), firstContactTimelinePositionMs: null, contactEpisodeId: null, evidenceFrameId: null, calibrationId: null, consequenceApplied: false };
      if (continuous && prior) {
        const coverageStart = Math.max(prior.songTimeMs, Number(obstacle.intervalStartTimestampMs));
        const coverageEnd = Math.min(sample.songTimeMs, Number(obstacle.intervalEndTimestampMs));
        if (coverageStart <= coverageEnd) tracker = { ...tracker, coverage: addInterval(tracker.coverage, coverageStart, coverageEnd) };
        const contact = clipNoseSegment(obstacle, prior, sample);
        if (contact) {
          tracker = { ...tracker, contact: addInterval(tracker.contact, contact.startMs, contact.endMs), firstContactTimelinePositionMs: tracker.firstContactTimelinePositionMs ?? contact.startMs, evidenceFrameId: tracker.evidenceFrameId ?? sample.sourceFrameId, calibrationId: tracker.calibrationId ?? sample.calibrationId };
          const beganInside = pointContactsObstacle(obstacle, prior);
          const endedInside = pointContactsObstacle(obstacle, sample);
          if (!occupiedObstacleIds.has(eventId) && (!beganInside || contact.startMs >= prior.songTimeMs)) boundaries.push({ timelineMs: contact.startMs, kind: "enter", eventId });
          if (!endedInside) boundaries.push({ timelineMs: contact.endMs, kind: "exit", eventId });
        } else if (occupiedObstacleIds.has(eventId)) boundaries.push({ timelineMs: prior.songTimeMs, kind: "exit", eventId });
      } else if (pointContactsObstacle(obstacle, sample)) {
        tracker = { ...tracker, contact: addInterval(tracker.contact, sample.songTimeMs, sample.songTimeMs), firstContactTimelinePositionMs: tracker.firstContactTimelinePositionMs ?? sample.songTimeMs, evidenceFrameId: tracker.evidenceFrameId ?? sample.sourceFrameId, calibrationId: tracker.calibrationId ?? sample.calibrationId };
        // B12-squat (0.0.87): the discrete path (no continuous prior) used to
        // push an enter AND an exit at the same sample.songTimeMs. When both
        // land in one processObstacleBoundaries time-group, the enter sets
        // hazardContactSinceMs + occupies, then the exit immediately
        // de-occupies + releases — so the snapshot reads {active:false,
        // sinceMs, releasedAtMs} and the during-collision state vignette
        // (frame.hazardContactActive) never pulses. That is the playtest
        // symptom: the nose "went into the squat" but the red-edge vignette
        // did not fire. The contact OUTCOME is still recorded (tracker.contact
        // is independent of the boundaries), so the assembly's outcome-based
        // derivation fires — but the state-driven vignette does not.
        //
        // Fix: a first-ever discrete sample (prior === null, tracking is
        // normal) SUSTAINS the contact — push the enter only, and let the exit
        // be driven by the next sample that observes the nose outside (the
        // continuous path's !endedInside) or by finalizeBoxingObstacles when
        // the interval ends. This mirrors the continuous path's sustained
        // semantics (an inside sample does not push an exit). A severed
        // discrete sample (prior !== null && !continuous) keeps the
        // enter+exit flash: the tracking stall ends the episode, and the
        // pre-loop severing already cleared occupied + released, so the flash
        // nets to {active:false} exactly as before (no behavior change for the
        // stall case).
        if (prior === null) boundaries.push({ timelineMs: sample.songTimeMs, kind: "enter", eventId });
        else boundaries.push({ timelineMs: sample.songTimeMs, kind: "enter", eventId }, { timelineMs: sample.songTimeMs, kind: "exit", eventId });
      }
      obstacleStates.set(eventId, tracker);
    }
    processObstacleBoundaries(boundaries);
    previousNoseSample = sample; previousNoseTimelineMs = timelinePositionMs;
    // Flow-aligned: finalize AFTER the current frame's sample was scored, so
    // the sample that crosses intervalEnd extends coverage to intervalEnd and
    // a full safe pass can finalize as "avoided" (htc8).
    finalizeBoxingObstacles(obstacles);
  }

  /**
   * L-F7 (0.0.61, htc8): finalize expired boxing obstacles into
   * `obstacleOutcomes` (one outcome per event, one-shot via the
   * `obstacleOutcomes` exclusion filter in evaluateBoxingObstacles). Called
   * AFTER the current frame's sample has been scored — or from every
   * no-sample early-return path — so the expired-obstacle close-out happens
   * on the same tick in both cases, exactly like
   * evaluateFlowObstacles' trailing `finalizeObstacles`. The L-B2/L-B3
   * release wiring (releasedAtMs set, sinceMs retained) is unchanged.
   * @param {readonly DataRecord[]} obstacles @param {boolean} [beforeEnd] Finalize even if the interval is still running.
   */
  function finalizeBoxingObstacles(obstacles, beforeEnd = false) {
    for (const obstacle of obstacles) {
      if (!beforeEnd && timelinePositionMs < Number(obstacle.intervalEndTimestampMs)) continue;
      const eventId = String(obstacle.eventId);
      const tracker = obstacleStates.get(eventId) ?? { coverage: Object.freeze([]), contact: Object.freeze([]), firstContactTimelinePositionMs: null, contactEpisodeId: null, evidenceFrameId: null, calibrationId: null, consequenceApplied: false };
      const result = tracker.contact.length > 0 ? "contact" : coversInterval(tracker.coverage, Number(obstacle.intervalStartTimestampMs), Number(obstacle.intervalEndTimestampMs)) ? "avoided" : "unevaluated_tracking";
      const contactDurationMs = tracker.contact.reduce((total, interval) => total + interval.endMs - interval.startMs, 0);
      obstacleOutcomeIds.add(eventId);
      obstacleOutcomes.push(Object.freeze({ schema: "aerobeat/obstacle_outcome", version: 1, eventId, rulesetId: variant?.rulesetId, result, intervalStartTimestampMs: Number(obstacle.intervalStartTimestampMs), intervalEndTimestampMs: Number(obstacle.intervalEndTimestampMs), committedTimelinePositionMs: timelinePositionMs, firstContactTimelinePositionMs: tracker.firstContactTimelinePositionMs, contactDurationMs, contactEpisodeId: tracker.contactEpisodeId, evidenceFrameId: result === "contact" ? tracker.evidenceFrameId : null, calibrationId: result === "contact" ? tracker.calibrationId : null, consequenceApplied: tracker.consequenceApplied }));
      obstacleOutcomesUnsorted = true; obstacleOutcomesDirty = true;
      occupiedObstacleIds.delete(eventId);
      obstacleStates.delete(eventId);
      if (occupiedObstacleIds.size === 0) releaseHazardContact(timelinePositionMs);
    }
  }

  /**
   * 0.0.61 L-B2/L-B3 (3gb2): publish the hazard-contact RELEASE boundary. The moment an
   * obstacle episode ends — a clipped nose exit, an interval finalize, or ANY path
   * that empties `occupiedObstacleIds` (stale/invalid measurement, repeated-frame
   * re-baseline, frozen-episode re-baseline, non-continuous sample gap) — the
   * snapshot must carry the documented `{active:false, sinceMs:<entry RETAINED>,
   * releasedAtMs:<release tick>}` shape, not only on an explicit exit boundary. The
   * renderer's released-phase decay recomputes the release-moment pulse intensity
   * statelessly as activeIntensity(releasedAtMs, {active:true, sinceMs, releasedAtMs})
   * from (sinceMs, releasedAtMs, params) — so sinceMs MUST be retained on release:
   * a null sinceMs makes the release-moment intensity 0 and the vignette snap-offs
   * at exit. releasedAtMs is the most recent exit; a fresh episode's enter resets
   * both fields. No-op unless an episode is in flight (sinceMs !== null AND
   * releasedAtMs === null), so a published release is never overwritten by later
   * release paths and the fully-idle `{active:false, sinceMs:null, releasedAtMs:null}`
   * shape is never mutated, and only flow_colliders_v1 / boxing_collider_v1 (play
   * purpose) carry hazard-contact state.
   * @param {number} releaseTickMs - the song timeline position at which the episode closed.
   */
  function releaseHazardContact(releaseTickMs) {
    if (hazardContactSinceMs === null || hazardContactReleasedAtMs !== null || sessionPurpose !== "play") return;
    if (!(variant?.rulesetId === FLOW_COLLIDER_RULESET || isBoxingColliderRuleset(variant?.rulesetId))) return;
    hazardContactReleasedAtMs = releaseTickMs;
  }

  /** @param {readonly {timelineMs:number,kind:"enter"|"exit",eventId:string}[]} boundaries */
  function processObstacleBoundaries(boundaries) {
    const ordered = [...boundaries].sort((left, right) => left.timelineMs - right.timelineMs || (left.kind === right.kind ? compareCodePoints(left.eventId, right.eventId) : left.kind === "enter" ? -1 : 1));
    let index = 0;
    while (index < ordered.length) {
      const timelineMs = ordered[index].timelineMs; const group = [];
      while (index < ordered.length && ordered[index].timelineMs === timelineMs) group.push(ordered[index++]);
      const entrants = group.filter((entry) => entry.kind === "enter" && !occupiedObstacleIds.has(entry.eventId));
      if (occupiedObstacleIds.size === 0 && entrants.length > 0) {
        if ((variant?.rulesetId === FLOW_COLLIDER_RULESET || isBoxingColliderRuleset(variant?.rulesetId)) && sessionPurpose === "play") { hazardContactSinceMs = timelineMs; hazardContactReleasedAtMs = null; }
        obstacleEpisodeOrdinal += 1; const episodeId = `${sessionId}:g${generation}:obstacle:${obstacleEpisodeOrdinal}`;
        const winner = [...entrants].sort((left, right) => compareCodePoints(left.eventId, right.eventId))[0];
        for (const entry of entrants) { const tracker = obstacleStates.get(entry.eventId); if (tracker && tracker.contactEpisodeId === null) tracker.contactEpisodeId = episodeId; }
        // One streak break per contact episode, even for overlapping walls.
        const tracker = obstacleStates.get(winner.eventId);
        if (tracker) tracker.consequenceApplied = true;
        applyObstacleConsequence();
      }
      for (const entry of entrants) occupiedObstacleIds.add(entry.eventId);
      for (const entry of group) if (entry.kind === "exit") occupiedObstacleIds.delete(entry.eventId);
      if (occupiedObstacleIds.size === 0) releaseHazardContact(timelineMs);
    }
  }

  function applyObstacleConsequence() {
    if (!variant) return;
    if (variant.rulesetId === FLOW_COLLIDER_RULESET) { pendingHazardBreak = true; pendingObstacleContacts += 1; return; }
    const current = scorePartition(liveSwapScoreVariant ?? variant, profileIdentity, scoringSettings); const next = { ...current, combo: 0, obstacleContacts: Number(current.obstacleContacts ?? 0) + 1 };
    commitPartition(next);
  }

  /** @param {readonly DataRecord[]} obstacles @param {boolean} [beforeEnd] Finalize even if the interval is still running. */
  function finalizeObstacles(obstacles, beforeEnd = false) {
    for (const obstacle of obstacles) {
      if (!beforeEnd && timelinePositionMs < Number(obstacle.intervalEndTimestampMs)) continue;
      const eventId = String(obstacle.eventId); const tracker = obstacleStates.get(eventId) ?? { coverage: [], contact: [], firstContactTimelinePositionMs: null, contactEpisodeId: null, evidenceFrameId: null, calibrationId: null, consequenceApplied: false };
      const result = tracker.contact.length > 0 ? "contact" : coversInterval(tracker.coverage, Number(obstacle.intervalStartTimestampMs), Number(obstacle.intervalEndTimestampMs)) ? "avoided" : "unevaluated_tracking";
      const contactDurationMs = tracker.contact.reduce((total, interval) => total + interval.endMs - interval.startMs, 0);
      if (variant?.rulesetId === FLOW_COLLIDER_RULESET) {
        const outcome = Object.freeze({ schema: "aerobeat/flow_hazard_outcome", version: 1, eventId, rulesetId: FLOW_COLLIDER_RULESET, kind: "wall", result, committedTimelinePositionMs: timelinePositionMs, firstContactTimelinePositionMs: tracker.firstContactTimelinePositionMs, consequenceApplied: tracker.consequenceApplied });
        hazardOutcomes.push(outcome); hazardOutcomesDirty = true; finalizedObstacleIds.add(eventId);
        hazardOutcomesCacheDirty = true;
      } else {
        obstacleOutcomeIds.add(eventId);
        obstacleOutcomes.push(Object.freeze({ schema: "aerobeat/obstacle_outcome", version: 1, eventId, rulesetId: String(variant?.rulesetId ?? FLOW_COLLIDER_RULESET), result, intervalStartTimestampMs: Number(obstacle.intervalStartTimestampMs), intervalEndTimestampMs: Number(obstacle.intervalEndTimestampMs), committedTimelinePositionMs: timelinePositionMs, firstContactTimelinePositionMs: tracker.firstContactTimelinePositionMs, contactDurationMs, contactEpisodeId: tracker.contactEpisodeId, evidenceFrameId: result === "contact" ? tracker.evidenceFrameId : null, calibrationId: result === "contact" ? tracker.calibrationId : null, consequenceApplied: tracker.consequenceApplied }));
      }
      obstacleOutcomesUnsorted = true; obstacleOutcomesDirty = true;
      occupiedObstacleIds.delete(eventId); obstacleStates.delete(eventId);
      if (occupiedObstacleIds.size === 0) releaseHazardContact(timelinePositionMs);
    }
    if (obstacleOutcomesUnsorted) { obstacleOutcomes.sort((left, right) => compareCodePoints(String(left.eventId), String(right.eventId))); obstacleOutcomesUnsorted = false; obstacleOutcomesDirty = true; }
  }

  function evaluateFlowColliderNotesAndBombs() {
    if (colliderIdleFrame) { finalizeColliderEvents(); return; }
    if (!variant || variant.rulesetId !== FLOW_COLLIDER_RULESET || !latestEvidence || !lastInput) { finalizeColliderEvents(); return; }
    const left = requiredEquipmentRoles().includes("left_wrist") ? measuredColliderSample(/** @type {DataRecord} */ (latestEvidence), lastInput, "left_wrist", timelinePositionMs, timestampMs) : null;
    const right = requiredEquipmentRoles().includes("right_wrist") ? measuredColliderSample(/** @type {DataRecord} */ (latestEvidence), lastInput, "right_wrist", timelinePositionMs, timestampMs) : null;
    const validSample = left ?? right;
    if (!validSample || validSample.calibrationId !== calibrationId) { clearColliderSamples(); finalizeColliderEvents(); return; }
    /* F4 (0.0.60): a frozen frame re-publishes ONE held frame, repeating its
       sourceFrameId and measurementTimestampMs on every tick, so measured-frame
       identity would swallow every tick after the first. Frozen frames use
       (calibrationId, frozenTickId) as their per-tick identity: a strictly
       increasing frozenTickId is a NEW frame that must update the sweep
       baseline and proceed to candidate evaluation (point contact can fire);
       a repeated tick is an idempotent re-publish, and a lower tick is a new
       freeze episode that re-baselines without evaluating. Measured frames
       keep their exact current identity and monotonicity behavior. */
    const frozenTickId = latestEvidence.provenance === "frozen" ? /** @type {number} */ (latestEvidence.frozenTickId) : null;
    const frameId = frozenTickId === null ? validSample.sourceFrameId : `frozen:${validSample.calibrationId}:${frozenTickId}`;
    const frame = Object.freeze({ frameId, measurementTimestampMs: validSample.measurementTimestampMs, calibrationId: validSample.calibrationId, sourceIdentity: validSample.sourceIdentity, frozenTickId });
    if (lastColliderFrame?.frameId === frame.frameId && lastColliderFrame.frozenTickId === frame.frozenTickId) {
      if (lastColliderFrame.measurementTimestampMs === frame.measurementTimestampMs && lastColliderFrame.calibrationId === frame.calibrationId && lastColliderFrame.sourceIdentity === frame.sourceIdentity) { finalizeColliderEvents(); return; }
      clearColliderSamples(); finalizeColliderEvents(); return;
    }
    if (frozenTickId !== null) {
      if (lastColliderFrame !== null && (frame.sourceIdentity !== lastColliderFrame.sourceIdentity || frame.calibrationId !== lastColliderFrame.calibrationId || lastColliderFrame.frozenTickId !== null && frozenTickId < lastColliderFrame.frozenTickId)) {
        clearColliderSamples(); lastColliderFrame = frame; previousLeftWristSample = left; previousRightWristSample = right; satisfyWristRecoveryBaselines(left, right); finalizeColliderEvents(); return;
      }
    } else if (lastColliderFrame && (frame.measurementTimestampMs <= lastColliderFrame.measurementTimestampMs || frame.sourceIdentity !== lastColliderFrame.sourceIdentity || frame.calibrationId !== lastColliderFrame.calibrationId)) {
      clearColliderSamples(); lastColliderFrame = frame; previousLeftWristSample = left; previousRightWristSample = right; satisfyWristRecoveryBaselines(left, right); finalizeColliderEvents(); return;
    }
    const seedLeftOnly = left !== null && leftWristBaselineRequired; const seedRightOnly = right !== null && rightWristBaselineRequired;
    const priorLeft = left === null || seedLeftOnly ? null : previousLeftWristSample; const priorRight = right === null || seedRightOnly ? null : previousRightWristSample;
    // Expose stable PRE-push histories for authored direction diagnostics.
    // The resolved pose array is the sole collision-volume authority.
    exposedLeftWristHistory = leftWristHistory;
    exposedRightWristHistory = rightWristHistory;
    // Append the CURRENT frame's full resolved poses to the swept history
    // BEFORE the candidate loop so the pose the test just measures is itself
    // a sample inside the window it sweeps (a pose is the authority for the
    // song-time at which its frame was measured). The bounded trim keeps the
    // history covering the deepest legal window plus margin.
    pushPoseHistoryForRole("left_wrist", left, 300 * 4 + sweptPoseHistoryMarginMs);
    pushPoseHistoryForRole("right_wrist", right, 300 * 4 + sweptPoseHistoryMarginMs);
    rememberColliderPublication();
    const evaluationLeftPoseHistory = evaluationPoseHistoryForRole("left_wrist", left);
    const evaluationRightPoseHistory = evaluationPoseHistoryForRole("right_wrist", right);
    /** @type {{event:DataRecord,contact:Readonly<{firstContactMs:number,hitDepthHalf:"front"|"back"}>,poseHistory:ReadonlyArray<Readonly<{t:number,pose:AeroResolvedEquipmentPose}>>,windowMs:number,volume:{scale:number,depthForward:number,depthBackward:number},afterWindowMs:number|null,hand:"left"|"right"}[]} */ const candidates = [];
    /** @type {string[]} */ const nearMisses = [];
    // Only notes whose window can reach the pose histories (the exact skip below) are visited.
    const [fromMs, toMs] = noteWindowBounds(evaluationLeftPoseHistory, evaluationRightPoseHistory);
    for (let index = firstEventIndexAtOrAfter(fromMs); index < events.length; index += 1) {
      const event = events[index];
      if (Number(event.centerTimestampMs) > toMs) break;
      if (!productionEventEligible(event) || judgedIds.has(String(event.eventId)) || event.type !== "note") continue;
      const eventSettings = flowColliderSettingsForEvent(event);
      const hand = event.hand === "right" ? "right" : "left";
      const current = hand === "right" ? right : left;
      if (current === null || (hand === "left" ? seedLeftOnly : seedRightOnly)) continue;
      const windowMs = Number(eventSettings.timingWindowMs);
      const poseHistory = hand === "right" ? evaluationRightPoseHistory : evaluationLeftPoseHistory;
      const afterWindowMs = (sessionPurpose === "play" || recordedPlayReplay) ? effectivePlayNoteAfterWindowMs(Number(event.centerTimestampMs), windowMs) : null;
      // Exact skip: the swept test below returns null (no sample time) for a note whose hit and
      // near windows both miss the pose history, so it is never built for one.
      if (sweptFlowWindowMissesHistory(poseHistory, Number(event.centerTimestampMs), windowMs, afterWindowMs, sessionInputKind === "xr" ? Math.max(windowMs, xrFlowEarlyWindowMs) : windowMs)) continue;
      // Time-based (swept) hit test: the resolved rotating saber reach
      // is the sole Flow hit volume, swept across the independent note
      // timing window using the bounded per-role pose history. The earliest
      // XY crossing that also satisfies authored direction registers the hit
      // and carries which half it fell in
      // (front = early, back = late). Projection into judge XY naturally
      // preserves local-axis roll and shortens under out-of-plane tilt; no
      // renderer/GLB bounds or fixed fallback apply.
      // VR sabers are Beat Saber-thin: half the blade radius, matching the rendered blade.
      const baseVolume = colliderVolumeSettings(eventSettings), volume = sessionInputKind === "xr" ? { ...baseVolume, scale: baseVolume.scale * 0.5 } : baseVolume;
      const direction = event.direction === undefined ? undefined : flowDirectionName(event.direction) ?? undefined;
      const qualifiesDirection = (contactMs) => {
        const samples = directionSamplesAtContact(poseHistory, contactMs, current);
        return matchesAuthoredDirection(direction, samples.first, samples.second, Number(eventSettings.directionToleranceDegrees));
      };
      const requiresDirection = eventSettings.enforceAuthoredDirection === true && event.direction !== undefined;
      const swept = sweptSaberContactsFlowTarget(event, poseHistory, windowMs, volume, afterWindowMs, frameReprojector(), requiresDirection ? qualifiesDirection : undefined, () => rejectedFlowDirectionIds.add(String(event.eventId)), sessionInputKind === "xr" ? true : "webcam");
      if (swept === null) continue;
      // A qualified near is only a private candidate: real capsule contact
      // anywhere in the eligible window still takes precedence.
      if ("nearMiss" in swept) {
        if (requiresDirection && !qualifiesDirection(swept.firstNearMs)) continue;
        nearMisses.push(String(event.eventId));
        continue;
      }
      candidates.push({ event, contact: swept, poseHistory, windowMs, volume, afterWindowMs, hand });
    }
    /** @type {typeof candidates} */ const accepted = [];
    for (const hand of /** @type {const} */ (["left", "right"])) {
      const ordered = candidates.filter((candidate) => candidate.hand === hand).sort((a, b) => a.contact.firstContactMs - b.contact.firstContactMs || Number(a.event.centerTimestampMs) - Number(b.event.centerTimestampMs) || compareCodePoints(String(a.event.eventId), String(b.event.eventId)));
      if (ordered.length === 0) continue;
      const chordCenter = Number(ordered[0].event.centerTimestampMs);
      accepted.push(...ordered.filter((candidate) => Number(candidate.event.centerTimestampMs) === chordCenter));
    }
    accepted.sort((a, b) => Number(a.event.centerTimestampMs) - Number(b.event.centerTimestampMs) || compareCodePoints(String(a.event.eventId), String(b.event.eventId)));
    for (const candidate of accepted) {
      const sliceT = internalFlowFirstContactSliceT(candidate.event, candidate.poseHistory, candidate.windowMs, candidate.volume, candidate.contact, candidate.afterWindowMs, frameReprojector(), sessionInputKind === "xr" ? xrFlowRowY : undefined, sessionInputKind === "xr" ? Math.max(candidate.windowMs, xrFlowEarlyWindowMs) : candidate.windowMs);
      recordJudgementAt(candidate.event, "hit", Object.freeze([]), /** @type {AeroGameplayEvidenceSnapshot} */ (latestEvidence), false, candidate.contact.firstContactMs, candidate.contact.hitDepthHalf);
      if (sliceT !== null && Number.isFinite(sliceT) && sliceT >= 0.15 && sliceT <= 0.85) flowSliceByEventId.set(String(candidate.event.eventId), sliceT);
    }
    // Do not publish or score noncontact; the same event may still be sliced.
    for (const eventId of nearMisses) if (!judgedIds.has(eventId)) pendingFlowNearIds.add(eventId);
    evaluateColliderBombs(left, right, priorLeft, priorRight, !seedLeftOnly, !seedRightOnly);
    previousLeftWristSample = left; previousRightWristSample = right; lastColliderFrame = frame; satisfyWristRecoveryBaselines(left, right);
    leftWristHistory = pushJudgeHistory(leftWristHistory, left); rightWristHistory = pushJudgeHistory(rightWristHistory, right);
    finalizeColliderEvents();
  }

  /**
   * Centre range outside which no swept test can have a sample: after `toMs` even the widest
   * timing window starts past both histories; before `fromMs` even the Play deadline
   * (centre + 1000 ms) ended before both.
   * @param {ReadonlyArray<Readonly<{t:number}>>} left @param {ReadonlyArray<Readonly<{t:number}>>} right @returns {[number, number]}
   */
  function noteWindowBounds(left, right) {
    let first = Infinity, last = -Infinity;
    if (left.length > 0) { first = left[0].t; last = left[left.length - 1].t; }
    if (right.length > 0) { first = Math.min(first, right[0].t); last = Math.max(last, right[right.length - 1].t); }
    return [first - Math.max(1000, maximumNoteTimingWindowMs), last + maximumNoteTimingWindowMs];
  }

  /**
   * 0.0.61: append one judge-space wrist sample to the bounded direction
   * history and keep only the last `maximumColliderSampleFreshnessMs` window.
   * Null (invalid/unavailable anchor) entries clear the history for that
   * wrist so a stale streak cannot steer the saber.
   *
   * @param {ReadonlyArray<Readonly<{t:number,x:number,y:number}>>} history
   * @param {ColliderSample | null} sample
   * @returns {ReadonlyArray<Readonly<{t:number,x:number,y:number}>>}
   */
  function pushJudgeHistory(history, sample) {
    if (sample === null) return Object.freeze([]);
    const entry = Object.freeze({ t: sample.measurementTimestampMs, x: sample.sx, y: sample.sy });
    const cutoff = entry.t - maximumColliderSampleFreshnessMs;
    // Copy into a fresh mutable array so the push never touches the shared
    // frozen empty-array constant (and never mutates a previous frozen
    // history, which would throw).
    const kept = [];
    for (let index = 0; index < history.length; index += 1) if (history[index].t > cutoff) kept.push(history[index]);
    kept.push(entry);
    return Object.freeze(kept);
  }

  /** @param {DataRecord} settings */
  function colliderVolumeSettings(settings) { return { scale: Number(settings.colliderScale), depthForward: Number(settings.colliderDepthForward), depthBackward: Number(settings.colliderDepthBackward), depthBackwardAthleteFacing: settings.colliderDepthBackwardAthleteFacing }; }

  /**
   * Push the current frame's full resolved pose into the bounded per-role
   * swept hit-test history. The trim covers the deepest legal timing window
   * (windowMs × depthBackward) plus margin so every window start is inside
   * the history. Null (no valid pose this tick) clears the history so a
   * stale streak cannot produce a fake crossing.
   *
   * The entry is stamped with the song position its frame was MEASURED at, not
   * the playhead that consumed it. A slow tracking pipeline then delays the
   * pose's arrival instead of shifting it forward on the timeline, which keeps
   * the swept test aligned with the beats the equipment actually passed. When
   * this hand has no usable sample this tick, nothing is pushed: the last real
   * measurement stays the authority instead of a held pose inventing motion.
   *
   * @param {"left_wrist" | "right_wrist"} role
   * @param {ColliderSample | null} sample This hand's measured sample, if any.
   * @param {number} trimMs
   */
  function pushPoseHistoryForRole(role, sample, trimMs) {
    // Frozen publications can score their held point now, but are not new
    // measurements and must not flatten the next measured-to-measured spline.
    if (latestEvidence?.provenance === "frozen") return;
    const pose = frameEquipmentPoses.get(role) ?? null;
    const entryTimeMs = sample === null ? Number.NaN : sample.songTimeMs;
    if (role === "left_wrist") leftPoseHistory = pushPoseHistory(leftPoseHistory, pose === null || !Number.isFinite(entryTimeMs) ? null : /** @type {AeroResolvedEquipmentPose} */ (pose), entryTimeMs, trimMs);
    else rightPoseHistory = pushPoseHistory(rightPoseHistory, pose === null || !Number.isFinite(entryTimeMs) ? null : /** @type {AeroResolvedEquipmentPose} */ (pose), entryTimeMs, trimMs);
  }

  /**
   * F4 uses only the current held point for evaluation; persistent control
   * points remain measured-only. This also keeps guard/slice diagnostics on
   * exactly the same transient geometry as their successful contact.
   * @param {"left_wrist" | "right_wrist"} role
   * @param {ColliderSample | null} sample
   * @returns {ReadonlyArray<Readonly<{t:number,pose:AeroResolvedEquipmentPose}>>}
   */
  function evaluationPoseHistoryForRole(role, sample) {
    if (latestEvidence?.provenance !== "frozen") return role === "left_wrist" ? leftPoseHistory : rightPoseHistory;
    const pose = frameEquipmentPoses.get(role);
    return pose && sample ? Object.freeze([Object.freeze({ t: sample.songTimeMs, pose })]) : Object.freeze([]);
  }

  /** @param {typeof directionFrom} target @param {ReadonlyArray<Readonly<{t:number,pose:AeroResolvedEquipmentPose}>>} history @param {number} t @param {ColliderSample} current */
  function fillDirectionSample(target, history, t, current) {
    if (sessionInputKind === "xr" && history[0].pose.mode === "flow") {
      // Project the blade's local +X endpoint, not the grip or collider depth extension.
      const pose = resolvePoseAt(history, t), q = pose.orientation;
      const length = saberCapsuleGeometry.end.x * pose.scale;
      target.sx = pose.anchor.x + length * (1 - 2 * (q.y * q.y + q.z * q.z));
      target.sy = pose.anchor.y + length * 2 * (q.x * q.y + q.w * q.z);
    } else {
      const stored = resolvePoseAnchorAt(history, t, target);
      if (stored !== undefined) { target.sx = stored.x; target.sy = stored.y; }
    }
    target.songTimeMs = t; target.measurementTimestampMs = current.measurementTimestampMs + (t - current.songTimeMs);
    target.sourceIdentity = current.sourceIdentity; target.calibrationId = current.calibrationId;
  }

  /**
   * Use the collision spline's nearby motion, not the webcam's whole sparse
   * gap, for the existing authored-direction predicate. These private samples
   * never enter evidence/history or action consumption. A frozen/single-point
   * history supplies no invented motion. No extrapolation beyond measurements.
   * @param {ReadonlyArray<Readonly<{t:number,pose:AeroResolvedEquipmentPose}>>} history
   * @param {number} contactMs
   * @param {ColliderSample} current
   * @returns {Readonly<{first:ColliderSample|null,second:ColliderSample}>}
   */
  function directionSamplesAtContact(history, contactMs, current) {
    if (history.length < 2) return Object.freeze({ first: null, second: current });
    const from = Math.max(history[0].t, contactMs - maximumColliderSampleGapMs / 2);
    const to = Math.min(history[history.length - 1].t, contactMs + maximumColliderSampleGapMs / 2);
    if (from >= to) return Object.freeze({ first: null, second: current });
    fillDirectionSample(directionFrom, history, from, current);
    fillDirectionSample(directionTo, history, to, current);
    return directionPair;
  }

  /** @param {ColliderSample | null} left @param {ColliderSample | null} right @param {ColliderSample | null} priorLeft @param {ColliderSample | null} priorRight @param {boolean} evaluateLeft @param {boolean} evaluateRight */
  function evaluateColliderBombs(left, right, priorLeft, priorRight, evaluateLeft, evaluateRight) {
    for (let index = colliderCursor(); index < events.length; index += 1) {
      const bomb = events[index];
      // A bomb further ahead than the widest window can be neither touched nor covered yet.
      if (Number(bomb.centerTimestampMs) - maximumNoteTimingWindowMs > timelinePositionMs) break;
      if (!productionEventEligible(bomb) || bomb.type !== "bomb" || bombOutcomeIds.has(String(bomb.eventId))) continue;
      const eventId = String(bomb.eventId); const settings = flowColliderSettingsForEvent(bomb); const windowMs = Number(settings.timingWindowMs); const start = Number(bomb.centerTimestampMs) - windowMs; const end = colliderBackFaceTimestampMs(Number(bomb.centerTimestampMs), windowMs);
      let tracker = bombStates.get(eventId) ?? { leftCoverage: Object.freeze([]), rightCoverage: Object.freeze([]), contactTimelinePositionMs: null, consequenceApplied: false };
      const leftContinuous = evaluateLeft && left !== null && isContinuousColliderSegment(priorLeft, left); const rightContinuous = evaluateRight && right !== null && isContinuousColliderSegment(priorRight, right);
      if (leftContinuous && priorLeft && left) { const coverageStart = Math.max(start, priorLeft.songTimeMs); const coverageEnd = Math.min(end, left.songTimeMs); if (coverageStart <= coverageEnd) tracker = { ...tracker, leftCoverage: addInterval(tracker.leftCoverage, coverageStart, coverageEnd) }; }
      if (rightContinuous && priorRight && right) { const coverageStart = Math.max(start, priorRight.songTimeMs); const coverageEnd = Math.min(end, right.songTimeMs); if (coverageStart <= coverageEnd) tracker = { ...tracker, rightCoverage: addInterval(tracker.rightCoverage, coverageStart, coverageEnd) }; }
      // Bombs belong only to the two measured wrist spheres; equipment poses
      // remain the independent note authority and never extend bomb reach.
      const leftContact = !evaluateLeft || left === null ? null : wristBombSphereContactsFlowTarget(bomb, left, settings, sessionInputKind === "xr" ? xrFlowRowY : undefined) ? left.songTimeMs : null;
      const rightContact = !evaluateRight || right === null ? null : wristBombSphereContactsFlowTarget(bomb, right, settings, sessionInputKind === "xr" ? xrFlowRowY : undefined) ? right.songTimeMs : null;
      const contact = leftContact === null ? rightContact ?? undefined : rightContact === null ? leftContact : Math.min(Number(leftContact), Number(rightContact));
      if (contact !== undefined && tracker.contactTimelinePositionMs === null) {
        tracker = { ...tracker, contactTimelinePositionMs: Number(contact), consequenceApplied: true };
        hazardOutcomes.push(Object.freeze({ schema: "aerobeat/flow_hazard_outcome", version: 1, eventId, rulesetId: FLOW_COLLIDER_RULESET, kind: "bomb", result: "contact", committedTimelinePositionMs: timelinePositionMs, consequenceApplied: true })); hazardOutcomesDirty = true; bombOutcomeIds.add(eventId);
        hazardOutcomesCacheDirty = true;
        pendingHazardBreak = true; pendingBombContacts += 1;
      }
      bombStates.set(eventId, tracker);
    }
  }

  function finalizeColliderEvents() {
    if (!variant || variant.rulesetId !== FLOW_COLLIDER_RULESET) return;
    for (let index = colliderCursor(); index < events.length; index += 1) {
      const event = events[index];
      // Every deadline is at or after the centre.
      if (Number(event.centerTimestampMs) > timelinePositionMs) break;
      if (!productionEventEligible(event)) continue;
      const eventId = String(event.eventId); const settings = flowColliderSettingsForEvent(event); const center = Number(event.centerTimestampMs); const windowMs = Number(settings.timingWindowMs);
      const late = event.type === "note" ? effectivePlayNoteAfterWindowMs(center, windowMs) : colliderBackFaceTimestampMs(center, windowMs);
      if (event.type === "note" && !judgedIds.has(eventId) && timelinePositionMs > late) recordJudgementAt(event, "miss", pendingFlowNearIds.has(eventId) ? Object.freeze(["near_timing"]) : colliderMissDiagnostics(event), null, false, null);
      else if ((event.type === "arc" || event.type === "burst") && !judgedIds.has(eventId) && timelinePositionMs >= Number(event.centerTimestampMs)) recordJudgement(event, "ignored", Object.freeze([]), null, false);
      else if (event.type === "bomb" && timelinePositionMs > late && !bombOutcomeIds.has(eventId)) {
        const tracker = bombStates.get(eventId) ?? { leftCoverage: [], rightCoverage: [], contactTimelinePositionMs: null, consequenceApplied: false };
        const result = coversInterval(tracker.leftCoverage, Number(event.centerTimestampMs) - Number(settings.timingWindowMs), late) && coversInterval(tracker.rightCoverage, Number(event.centerTimestampMs) - Number(settings.timingWindowMs), late) ? "avoided" : "unevaluated_tracking";
        hazardOutcomes.push(Object.freeze({ schema: "aerobeat/flow_hazard_outcome", version: 1, eventId, rulesetId: FLOW_COLLIDER_RULESET, kind: "bomb", result, committedTimelinePositionMs: timelinePositionMs, consequenceApplied: false })); hazardOutcomesDirty = true; bombOutcomeIds.add(eventId);
        hazardOutcomesCacheDirty = true;
        bombStates.delete(eventId);
      }
    }
    // kpxg (0.0.61): the array is only ever appended to and the push sites
    // always commit at the current (max) timeline position, so a no-op sort is
    // pure late-song churn. Sort only when a push set `hazardOutcomesDirty`
    // (semantics identical to the previous unconditional sort — the sort still
    // runs on the tick after any push; it is skipped only when nothing changed).
    if (hazardOutcomesDirty) { hazardOutcomes.sort((a, b) => Number(a.committedTimelinePositionMs) - Number(b.committedTimelinePositionMs) || compareCodePoints(String(a.eventId), String(b.eventId))); hazardOutcomesDirty = false; hazardOutcomesCacheDirty = true; }
  }

  /** @param {DataRecord} event */
  function colliderMissDiagnostics(event) {
    if (!latestEvidence || !lastInput) return Object.freeze(["no_input"]);
    if (latestEvidence.calibrationId !== calibrationId) return Object.freeze(["calibration_mismatch"]);
    const age = timestampMs - latestEvidence.measurementTimestampMs;
    if (age < 0 || age > maximumColliderJudgementAgeMs) return Object.freeze(["stale_input"]);
    return Object.freeze([rejectedFlowDirectionIds.has(String(event.eventId)) ? "wrong_direction" : "wrong_collider"]);
  }

  function clearColliderSamples() { lastColliderPublication = null; colliderIdleFrame = false; previousLeftWristSample = null; previousRightWristSample = null; lastColliderFrame = null; leftWristHistory = Object.freeze([]); rightWristHistory = Object.freeze([]); leftPoseHistory = Object.freeze([]); rightPoseHistory = Object.freeze([]); exposedLeftWristHistory = null; exposedRightWristHistory = null; }
  /** @param {boolean} [requireRecoveryBaselines] */
  function clearContinuousCollisionHistory(requireRecoveryBaselines = true) {
    pendingFlowNearIds.clear(); rejectedFlowDirectionIds.clear(); clearColliderSamples(); cancelKneeHandSequences(); previousNoseSample = null; lastObstacleSourceIdentity = null; occupiedObstacleIds.clear(); hazardContactSinceMs = null; hazardContactReleasedAtMs = null;
    if (requireRecoveryBaselines && (variant?.rulesetId === FLOW_COLLIDER_RULESET || isBoxingColliderRuleset(variant?.rulesetId))) { leftWristBaselineRequired = true; rightWristBaselineRequired = true; noseBaselineRequired = true; }
  }
  /** @param {ColliderSample | null} left @param {ColliderSample | null} right */
  function satisfyWristRecoveryBaselines(left, right) { if (left !== null) leftWristBaselineRequired = false; if (right !== null) rightWristBaselineRequired = false; }

  function applyPendingColliderHazards() {
    if (!pendingHazardBreak || !variant) return;
    const current = scorePartition(liveSwapScoreVariant ?? variant, profileIdentity, scoringSettings);
    commitPartition({ ...current, combo: 0, bombContacts: Number(current.bombContacts ?? 0) + pendingBombContacts, obstacleContacts: Number(current.obstacleContacts ?? 0) + pendingObstacleContacts });
    pendingHazardBreak = false; pendingBombContacts = 0; pendingObstacleContacts = 0;
  }

  /**
   * Boxing Collider (boxing_collider_v1) scoring: swept 2.5D wrist contacts at
   * reach-row targets (shared contracts row mapping), straight/hook/uppercut
   * hand-attributed, straight ALWAYS overlap-only, uppercut/hook optionally
   * direction-enforced. Guards run in collision or gesture mode; neither lets
   * the nose guard; straight 100ms hold semantics do not apply.
   */
  function evaluateBoxingColliderNotes() {
    if (colliderIdleFrame) { finalizeBoxingColliderEvents(); return; }
    if (!variant || !isBoxingColliderRuleset(variant.rulesetId) || !latestEvidence || !lastInput) { finalizeBoxingColliderEvents(); return; }
    // Gesture mode evaluates pure normalized landmarks on every fresh
    // evidence frame; the collider-sample/recovery plumbing below is
    // collision-mode only and must not veto a pose Count. Late-window misses
    // still finalize through the shared path in both modes.
    if (boxingColliderSettings.guardCountMode === "gesture") { evaluateBoxingColliderGestureFrames(); finalizeBoxingColliderEvents(); return; }
    const left = requiredEquipmentRoles().includes("left_wrist") ? measuredColliderSample(/** @type {DataRecord} */ (latestEvidence), lastInput, "left_wrist", timelinePositionMs, timestampMs) : null;
    const right = requiredEquipmentRoles().includes("right_wrist") ? measuredColliderSample(/** @type {DataRecord} */ (latestEvidence), lastInput, "right_wrist", timelinePositionMs, timestampMs) : null;
    const validSample = left ?? right;
    if (!validSample || validSample.calibrationId !== calibrationId) { clearColliderSamples(); finalizeBoxingColliderEvents(); return; }
    /* F4 (0.0.60): frozen frames use (calibrationId, frozenTickId) as their
       per-tick identity — see the Flow Colliders mirror in
       evaluateFlowColliderNotesAndBombs. A strictly increasing frozenTickId is
       a NEW frame; a repeated tick is idempotent; a lower tick (new freeze
       episode) re-baselines without evaluating. Measured frames keep their
       exact current identity and monotonicity behavior. */
    const frozenTickId = latestEvidence.provenance === "frozen" ? /** @type {number} */ (latestEvidence.frozenTickId) : null;
    const frameId = frozenTickId === null ? validSample.sourceFrameId : `frozen:${validSample.calibrationId}:${frozenTickId}`;
    const frame = Object.freeze({ frameId, measurementTimestampMs: validSample.measurementTimestampMs, calibrationId: validSample.calibrationId, sourceIdentity: validSample.sourceIdentity, frozenTickId });
    if (lastColliderFrame?.frameId === frame.frameId && lastColliderFrame.frozenTickId === frame.frozenTickId) {
      if (lastColliderFrame.measurementTimestampMs === frame.measurementTimestampMs && lastColliderFrame.calibrationId === frame.calibrationId && lastColliderFrame.sourceIdentity === frame.sourceIdentity) { finalizeBoxingColliderEvents(); return; }
      clearColliderSamples(); finalizeBoxingColliderEvents(); return;
    }
    if (frozenTickId !== null) {
      if (lastColliderFrame !== null && (frame.sourceIdentity !== lastColliderFrame.sourceIdentity || frame.calibrationId !== lastColliderFrame.calibrationId || lastColliderFrame.frozenTickId !== null && frozenTickId < lastColliderFrame.frozenTickId)) {
        clearColliderSamples(); lastColliderFrame = frame; previousLeftWristSample = left; previousRightWristSample = right; satisfyWristRecoveryBaselines(left, right); finalizeBoxingColliderEvents(); return;
      }
    } else if (lastColliderFrame && (frame.measurementTimestampMs <= lastColliderFrame.measurementTimestampMs || frame.sourceIdentity !== lastColliderFrame.sourceIdentity || frame.calibrationId !== lastColliderFrame.calibrationId)) {
      clearColliderSamples(); lastColliderFrame = frame; previousLeftWristSample = left; previousRightWristSample = right; satisfyWristRecoveryBaselines(left, right); finalizeBoxingColliderEvents(); return;
    }
    const seedLeftOnly = left !== null && leftWristBaselineRequired; const seedRightOnly = right !== null && rightWristBaselineRequired;
    const reach = Object.freeze({ topRowReachWU: Number(boxingColliderSettings.topRowReachWU), bottomRowReachWU: Number(boxingColliderSettings.bottomRowReachWU) });
    // Append the CURRENT frame's full resolved poses to the swept history
    // BEFORE the candidate loop (same ordering invariant as the Flow
    // collider: the pose the test measures is itself a sample inside the
    // window it sweeps).
    pushPoseHistoryForRole("left_wrist", left, 300 * 4 + sweptPoseHistoryMarginMs);
    pushPoseHistoryForRole("right_wrist", right, 300 * 4 + sweptPoseHistoryMarginMs);
    rememberColliderPublication();
    const evaluationLeftPoseHistory = evaluationPoseHistoryForRole("left_wrist", left);
    const evaluationRightPoseHistory = evaluationPoseHistoryForRole("right_wrist", right);
    /** @type {{event:DataRecord,evidence:ColliderSample,contactMs:number,hand:"left"|"right",hitDepthHalf:"front"|"back"}[]} */ const candidates = [];
    /** @type {{event:DataRecord,contactMs:number,hitDepthHalf:"front"|"back"}[]} */ const guardCandidates = [];
    // Only notes and guards whose window can reach the pose histories are visited.
    const [fromMs, toMs] = noteWindowBounds(evaluationLeftPoseHistory, evaluationRightPoseHistory);
    for (let index = firstEventIndexAtOrAfter(fromMs); index < events.length; index += 1) {
      const event = events[index];
      if (Number(event.centerTimestampMs) > toMs) break;
      if (!productionEventEligible(event) || judgedIds.has(String(event.eventId))) continue;
      const action = expectedAction(event);
      if (!obstaclesEnabled && (action === "squat" || action === "weave_left" || action === "weave_right")) continue;
      if (PUNCH_ACTIONS.includes(action)) {
        const hand = action.endsWith("_right") ? "right" : "left";
        const current = hand === "right" ? right : left;
        if (current === null || (hand === "left" ? seedLeftOnly : seedRightOnly)) continue;
        // Exact skip: the swept test's own early exit (no sample time) for a window outside the history.
        const punchHistory = hand === "right" ? evaluationRightPoseHistory : evaluationLeftPoseHistory, punchWindowMs = Number(boxingColliderSettings.timingWindowMs);
        if (sweptBoxingWindowMissesHistory(punchHistory, Number(event.centerTimestampMs), punchWindowMs, (sessionPurpose === "play" || recordedPlayReplay) ? effectivePlayNoteAfterWindowMs(Number(event.centerTimestampMs), punchWindowMs) : null)) continue;
        const placement = Number(event.spatialTarget.targetCell);
        const target = Object.freeze({ centerTimestampMs: Number(event.centerTimestampMs), ...boxingTargetCenter(placement, /** @type {"straight"|"hook"|"uppercut"} */ (action.slice(0, action.indexOf("_"))), reach), ...(sessionInputKind === "xr" ? { halfSize: xrBoxingTargetHalfSizeWu, halfDepth: xrBoxingTargetHalfDepthWu } : { halfDepth: webcamBoxingTargetHalfDepthWu(punchWindowMs) }) });
        // Swept test: the shared flat-ended glove cylinder intersects the
        // authored XY note rectangle at its moving song-time Z. Depth controls
        // cylinder length only; the timing window is independent.
        const windowMs = Number(boxingColliderSettings.timingWindowMs);
        const volume = colliderVolumeSettings(boxingColliderSettings);
        const poseHistory = hand === "right" ? evaluationRightPoseHistory : evaluationLeftPoseHistory;
        const afterWindowMs = (sessionPurpose === "play" || recordedPlayReplay) ? effectivePlayNoteAfterWindowMs(Number(event.centerTimestampMs), windowMs) : null;
        // VR needs a real punch at the contact; webcam needs the authored direction there. Either way a
        // rejected overlap lets a later overlap in the window count.
        const swept = sweptGloveObbContactsBoxingTarget(target, poseHistory, windowMs, volume, afterWindowMs, frameReprojector(), event, sessionInputKind === "xr" ? (contactMs) => xrPunchQualifies(action, poseHistory, contactMs) : (contactMs) => { const samples = directionSamplesAtContact(poseHistory, contactMs, current); return matchesBoxingAuthoredDirection(action, samples.first, samples.second, boxingColliderSettings.enforceAuthoredDirection === true, Number(boxingColliderSettings.directionToleranceDegrees)); }, sessionInputKind === "xr" ? xrPunchVerdictReach : null);
        if (swept === null) continue;
        candidates.push({ event, evidence: current, contactMs: swept.firstContactMs, hand, hitDepthHalf: swept.hitDepthHalf });
      } else if (action === "guard") {
        const target = /** @type {DataRecord | undefined} */ (event.guardTarget);
        if (!target) continue;
        // Require every chart-selected glove, never just whichever wrist is visible.
        const windowMs = Number(boxingColliderSettings.timingWindowMs);
        const centerTimestampMs = Number(event.centerTimestampMs);
        let contactMs = -Infinity;
        let allFront = true;
        const guarded = requiredEquipmentRoles().every(role => {
          const isLeft = role === "left_wrist";
          if (isLeft ? left === null || seedLeftOnly : right === null || seedRightOnly) return false;
          const history = isLeft ? evaluationLeftPoseHistory : evaluationRightPoseHistory;
          if (sweptBoxingWindowMissesHistory(history, centerTimestampMs, windowMs)) return false;
          const cell = Number(isLeft ? target.leftCell : target.rightCell);
          const shield = Object.freeze({ centerTimestampMs, ...boxingTargetCenter(cell, "guard", reach), ...(sessionInputKind === "xr" ? {} : { halfDepth: webcamBoxingTargetHalfDepthWu(windowMs) }) });
          const swept = sweptGloveObbContactsBoxingTarget(shield, history, windowMs, colliderVolumeSettings(boxingColliderSettings), null, frameReprojector(), event);
          if (!swept) return false;
          contactMs = Math.max(contactMs, swept.firstContactMs);
          allFront &&= swept.hitDepthHalf === "front";
          return true;
        });
        if (guarded) guardCandidates.push({ event, contactMs, hitDepthHalf: allFront ? "front" : "back" });
      }
    }
    /** @type {typeof candidates} */ const accepted = [];
    for (const hand of /** @type {const} */ (["left", "right"])) {
      const ordered = candidates.filter((candidate) => candidate.hand === hand).sort((a, b) => a.contactMs - b.contactMs || Number(a.event.centerTimestampMs) - Number(b.event.centerTimestampMs) || compareCodePoints(String(a.event.eventId), String(b.event.eventId)));
      if (ordered.length === 0) continue;
      const chordCenter = Number(ordered[0].event.centerTimestampMs);
      accepted.push(...ordered.filter((candidate) => Number(candidate.event.centerTimestampMs) === chordCenter));
    }
    accepted.sort((a, b) => Number(a.event.centerTimestampMs) - Number(b.event.centerTimestampMs) || compareCodePoints(String(a.event.eventId), String(b.event.eventId)));
    for (const candidate of accepted) recordJudgementAt(candidate.event, "hit", Object.freeze([]), /** @type {AeroGameplayEvidenceSnapshot} */ (latestEvidence), false, candidate.contactMs, candidate.hitDepthHalf);
    for (const candidate of guardCandidates) recordJudgementAt(candidate.event, "hit", Object.freeze([]), /** @type {AeroGameplayEvidenceSnapshot} */ (latestEvidence), false, candidate.contactMs, candidate.hitDepthHalf);
    previousLeftWristSample = left; previousRightWristSample = right; lastColliderFrame = frame; satisfyWristRecoveryBaselines(left, right);
    finalizeBoxingColliderEvents();
  }

  /** Keep reducer ownership aligned with immutable configured events, including chart swaps. */
  function synchronizeKneeHandSequences(reset = false) {
    const retained = new Set();
    for (const event of events) {
      if (!isKneeHandAction(expectedAction(event))) continue;
      const id = String(event.eventId); retained.add(id);
      if (reset || kneeHandSequences.get(id)?.event !== event) kneeHandSequences.set(id, { event, config: kneeHandConfiguration(event), state: createKneeHandSequenceState() });
    }
    for (const id of kneeHandSequences.keys()) if (!retained.has(id)) kneeHandSequences.delete(id);
  }

  /** Cancel only sequences that have begun, never tomorrow's preparation window. */
  function cancelKneeHandSequences() {
    for (const sequence of kneeHandSequences.values()) {
      if (sequence.state.lastFrameId === null && timelinePositionMs < sequence.config.phases.prepareStartMs) continue;
      sequence.state = advanceKneeHandSequence(sequence.config, sequence.state, { timestampMs, timelinePositionMs, calibrationId: String(calibrationId ?? ""), input: null, upperBodyTracked: false, cancelled: true });
    }
  }

  /** Measured wrists only; no retimed sample, leg pose or separate scoring route. */
  function evaluateKneeHandSequences() {
    for (const sequence of kneeHandSequences.values()) {
      const { event, config } = sequence; const id = String(event.eventId);
      if (!productionEventEligible(event) || judgedIds.has(id) || Number(event.centerTimestampMs) <= seekExcludedThroughMs || timelinePositionMs < config.phases.prepareStartMs) continue;
      const evidence = /** @type {AeroGameplayEvidenceSnapshot | null} */ (lastInput?.latestEvidence ?? null);
      const sameFreshFrame = evidence?.provenance === "measured" && evidence.measuredSourceFrameId === sequence.state.lastFrameId && evidence.measurementTimestampMs === sequence.state.lastMeasurementMs && evidence.calibrationId === sequence.state.calibrationId && lastInput?.sourceIdentity === sequence.state.sourceIdentity && timestampMs - evidence.measurementTimestampMs >= 0 && timestampMs - evidence.measurementTimestampMs <= config.freshnessMs;
      if (!sameFreshFrame) sequence.state = advanceKneeHandSequence(config, sequence.state, { timestampMs, timelinePositionMs, calibrationId: String(calibrationId ?? ""), input: lastInput, upperBodyTracked: sessionPurpose === "visual_test" || safetyReady });
      if (sequence.state.terminalContact && !sameFreshFrame) {
        const contactMs = /** @type {number} */ (sequence.state.contactTimeMs);
        recordJudgementAt(event, "hit", Object.freeze([]), evidence, false, contactMs, contactMs <= Number(event.centerTimestampMs) ? "front" : "back");
      }
    }
    finalizeExpiredKneeHandSequences();
  }

  function finalizeExpiredKneeHandSequences() {
    for (const { event, config } of kneeHandSequences.values()) {
      if (!productionEventEligible(event) || judgedIds.has(String(event.eventId)) || Number(event.centerTimestampMs) <= seekExcludedThroughMs) continue;
      if (timelinePositionMs > config.phases.contactMs + config.contactToleranceMs) recordJudgementAt(event, "miss", boxingColliderMissDiagnostics(event), null, false, null);
    }
  }

  function kneeHandSequenceSnapshot() {
    if (destroyed) return EMPTY_KNEE_HAND_SEQUENCES;
    // 14zh3: one shared frozen empty array when there are no live sequences (Flow).
    if (kneeHandSequences.size === 0) return EMPTY_KNEE_HAND_SEQUENCES;
    // Presentation needs the real authored clock/geometry before acquisition opens.
    // Exposing future state does not evaluate input or advance the native sequence.
    return Object.freeze([...kneeHandSequences.values()].filter(({ config, event }) => Number(event.centerTimestampMs) > seekExcludedThroughMs && timelinePositionMs < config.phases.recoveryEndMs).map(({ event, config, state: sequenceState }) => Object.freeze({ eventId: String(event.eventId), endpointSide: event.endpointSide, phases: config.phases, trails: config.trails, view: getKneeHandSequenceView(config, sequenceState, timelinePositionMs) })));
  }

  /**
   * Gesture-mode guard evaluation on one fresh evidence frame: the Godot
   * guard-gesture port over normalized landmarks, windowed by each guard's
   * instantaneous-checkpoint timing window. One Count per guard.
   */
  function evaluateBoxingColliderGestureFrames() {
    if (latestEvidence === null || lastInput === null) return;
    const roles = requiredEquipmentRoles();
    const gesture = guardGestureFromEvidence(/** @type {DataRecord} */ (latestEvidence), undefined, roles.length === 1 ? roles[0] : undefined);
    if (gesture !== true) return;
    for (const event of events) {
      if (!productionEventEligible(event) || judgedIds.has(String(event.eventId))) continue;
      const action = expectedAction(event);
      if (action !== "guard") continue;
      const checkpoint = /** @type {DataRecord | undefined} */ (event.checkpoint);
      const windowMs = checkpoint !== undefined && typeof checkpoint.timingWindowMs === "number" ? Number(checkpoint.timingWindowMs) : Number(boxingColliderSettings.timingWindowMs);
      if (latestEvidenceTimelineMs < Number(event.centerTimestampMs) - windowMs || latestEvidenceTimelineMs > Number(event.centerTimestampMs) + windowMs) continue;
      recordJudgementAt(event, "hit", Object.freeze([]), /** @type {AeroGameplayEvidenceSnapshot} */ (latestEvidence), false, latestEvidenceTimelineMs);
    }
  }

  /** @param {DataRecord} event */
  function boxingColliderMissDiagnostics(event) {
    if (!latestEvidence || !lastInput) return Object.freeze(["no_input"]);
    if (latestEvidence.calibrationId !== calibrationId) return Object.freeze(["calibration_mismatch"]);
    const age = timestampMs - latestEvidence.measurementTimestampMs;
    if (age < 0 || age > maximumColliderJudgementAgeMs) return Object.freeze(["stale_input"]);
    const settings = boxingColliderSettingsForEvent(event);
    const action = expectedAction(event);
    if (settings.enforceAuthoredDirection === true && (action === "uppercut_left" || action === "uppercut_right" || action === "hook_left" || action === "hook_right")) return Object.freeze(["wrong_direction"]);
    return Object.freeze(["wrong_collider"]);
  }

  function finalizeBoxingColliderEvents() {
    if (!variant || !isBoxingColliderRuleset(variant.rulesetId)) return;
    for (let index = colliderCursor(); index < events.length; index += 1) {
      const event = events[index];
      // Every deadline is at or after the centre.
      if (Number(event.centerTimestampMs) > timelinePositionMs) break;
      if (!productionEventEligible(event)) continue;
      const eventId = String(event.eventId);
      if (judgedIds.has(eventId)) continue;
      const settings = boxingColliderSettingsForEvent(event);
      const action = expectedAction(event);
      // Squat/weave intervals finalize through evaluateBoxingObstacles, not
      // the note judge. A clean dodge must never become an expired-note Miss.
      if (action === "squat" || action === "weave_left" || action === "weave_right") continue;
      if (isKneeHandAction(action)) continue; // Its full phase window is finalized by the shared reducer route.
      const center = Number(event.centerTimestampMs); const windowMs = Number(settings.timingWindowMs);
      const late = PUNCH_ACTIONS.includes(action) ? effectivePlayNoteAfterWindowMs(center, windowMs) : colliderBackFaceTimestampMs(center, windowMs);
      if (action === "guard" && typeof event.checkpoint?.timingWindowMs === "number" && Number(event.checkpoint.timingWindowMs) > 0) {
        const guardWindowMs = Number(event.checkpoint.timingWindowMs);
        if (timelinePositionMs > Number(event.centerTimestampMs) + guardWindowMs) recordJudgementAt(event, "miss", boxingColliderMissDiagnostics(event), null, false, null);
        continue;
      }
      if (timelinePositionMs > late) recordJudgementAt(event, "miss", boxingColliderMissDiagnostics(event), null, false, null);
    }
  }

  function judgeLiveEvents() {
    for (const event of events) {
      // Time-sorted: nothing this far ahead can be hit, ignored or missed yet.
      if (Number(event.centerTimestampMs) - prototypeJudgementDefaults.timingWindowBeforeMs > timelinePositionMs && Number(event.centerTimestampMs) > timelinePositionMs) break;
      const eventId = String(event.eventId);
      if (!productionEventEligible(event) || judgedIds.has(eventId)) continue;
      if (!obstaclesEnabled && (event.type === "obstacle" || event.type === "squat" || event.type === "weave_left" || event.type === "weave_right")) continue;
      const center = Number(event.centerTimestampMs);
      const eventVariant = variantForEvent(event);
      if (eventVariant.mode === "flow" && event.type !== "note") {
        if (event.type === "obstacle") continue;
        if (timelinePositionMs >= center) recordJudgement(event, "ignored", Object.freeze([]), null, false);
        continue;
      }
      if (timelinePositionMs < center - prototypeJudgementDefaults.timingWindowBeforeMs) continue;
      if (tryHit(event, false)) continue;
      if (timelinePositionMs > center + prototypeJudgementDefaults.timingWindowAfterMs) {
        recordJudgement(event, "miss", missDiagnostics(event), null, false);
      }
    }
  }

  function judgeShadowEvents() {
    if (!latestEvidence || !lastInput || latestEvidence.calibrationId !== calibrationId) return;
    const evidenceAge = timestampMs - latestEvidence.measurementTimestampMs;
    if (evidenceAge < 0 || evidenceAge > prototypeJudgementDefaults.checkpointFreshnessMs) return;
    for (const shadow of shadowVariants) {
      const shadowEvents = Array.isArray(shadow.resolvedEvents) ? shadow.resolvedEvents : [];
      for (const eventValue of shadowEvents) {
        if (!isPlainRecord(eventValue)) continue;
        const event = /** @type {DataRecord} */ (eventValue);
        if (Number(event.centerTimestampMs) <= seekExcludedThroughMs) continue;
        const key = `${String(shadow.variantId)}:${String(event.eventId)}:${latestEvidence.measuredSourceFrameId}`;
        if (shadowConsumed.has(key)) continue;
        const center = Number(event.centerTimestampMs);
        if (Math.abs(latestEvidenceTimelineMs - center) > prototypeJudgementDefaults.timingWindowAfterMs) continue;
        const match = matchEvent(event, shadow, latestEvidence, lastInput);
        if (match.hit) {
          shadowConsumed.add(key);
          shadowJudgements.push(makeJudgement(event, shadow, "hit", match.diagnostics, latestEvidence, latestEvidenceTimelineMs, timelinePositionMs, true, sessionPurpose, "good")); shadowJudgementsDirty = true;
        }
      }
    }
  }

  /** @param {DataRecord} event @param {boolean} shadow */
  function tryHit(event, shadow) {
    if (!latestEvidence || !lastInput) return false;
    if (latestEvidence.calibrationId !== calibrationId) return false;
    const evidenceAge = timestampMs - latestEvidence.measurementTimestampMs;
    if (evidenceAge < 0 || evidenceAge > prototypeJudgementDefaults.checkpointFreshnessMs) return false;
    const center = Number(event.centerTimestampMs);
    const offset = latestEvidenceTimelineMs - center;
    if (offset < -prototypeJudgementDefaults.timingWindowBeforeMs || offset > prototypeJudgementDefaults.timingWindowAfterMs) return false;
    const match = matchEvent(event, variantForEvent(event), latestEvidence, lastInput);
    if (!match.hit) return false;
    const action = expectedAction(event);
    const actionKey = `${latestEvidence.measuredSourceFrameId}|${action}`;
    if (consumedActions.has(actionKey)) {
      recordJudgement(event, "miss", Object.freeze(["action_consumed"]), latestEvidence, shadow);
      return true;
    }
    const category = eventCategory(event);
    const frameId = latestEvidence.measuredSourceFrameId;
    const consumedWindows = consumedGuardPunchWindows.get(frameId) ?? [];
    const oppositeOverlap = (category === "guard" || category === "punch") && consumedWindows.some((entry) => entry.category !== category && Math.abs(entry.centerTimestampMs - center) <= prototypeJudgementDefaults.timingWindowBeforeMs + prototypeJudgementDefaults.timingWindowAfterMs);
    if (oppositeOverlap) {
      recordJudgement(event, "miss", Object.freeze(["blocked_overlap"]), latestEvidence, shadow);
      return true;
    }
    consumedActions.add(actionKey);
    if (category === "guard" || category === "punch") consumedGuardPunchWindows.set(frameId, Object.freeze([...consumedWindows, Object.freeze({ category, centerTimestampMs: center })]));
    recordJudgement(event, "hit", match.diagnostics, latestEvidence, shadow);
    return true;
  }

  /** @param {DataRecord} event @param {"hit" | "miss" | "ignored"} result @param {readonly string[]} diagnostics @param {AeroGameplayEvidenceSnapshot | null} evidence @param {boolean} shadow */
  function recordJudgement(event, result, diagnostics, evidence, shadow) { recordJudgementAt(event, result, diagnostics, evidence, shadow, evidence ? latestEvidenceTimelineMs : null); }

  /**
   * Real Flow swept capsule contact is Great anywhere inside its existing
   * eligible window. Only finalized near_timing noncontact is Almost;
   * far misses still break the combo. Other rulesets retain their
   * established temporal grading, including Boxing's early/late split.
   * @param {"hit" | "miss" | "ignored"} result
   * @param {readonly string[]} diagnostics
   * @param {"front" | "back" | null} depthHalf
   * @param {string} rulesetId
   * @returns {"great" | "good" | "almost" | "miss" | "ignored"}
   */
  function resolveScoringTier(result, diagnostics, depthHalf, rulesetId) {
    if (rulesetId === FLOW_COLLIDER_RULESET) {
      if (result === "hit") return "great";
      if (result === "miss") return diagnostics.includes("near_timing") ? "almost" : "miss";
      return "ignored";
    }
    if (result === "hit" || result === "great" || result === "good") {
      if (depthHalf === "front") return "great";
      if (depthHalf === "back") return "good";
      return "good";
    }
    if (result === "miss") {
      if (diagnostics.includes("near_timing")) return "almost";
      return "miss";
    }
    return "ignored";
  }

  /** @param {string} eventId */
  function addJudgedId(eventId) {
    if (judgedIds.has(eventId)) return;
    judgedIds.add(eventId);
    let low = 0, high = sortedJudgedIds.length;
    while (low < high) { const mid = (low + high) >> 1; if (sortedJudgedIds[mid] < eventId) low = mid + 1; else high = mid; }
    sortedJudgedIds.splice(low, 0, eventId);
  }

  /** @param {DataRecord} event @param {"hit" | "miss" | "ignored"} result @param {readonly string[]} diagnostics @param {AeroGameplayEvidenceSnapshot | null} evidence @param {boolean} shadow @param {number | null} evidenceTimelineMs @param {"front" | "back" | null} [hitDepthHalf] */
  function recordJudgementAt(event, result, diagnostics, evidence, shadow, evidenceTimelineMs, hitDepthHalf = null) {
    if (joinWarmup && !shadow) {
      // Every miss path (expiry, near_timing, action_consumed, blocked_overlap) arrives here as "miss";
      // a passing arc or burst arrives as "ignored".
      if (result === "miss" || result === "ignored") {
        const eventId = String(event.eventId);
        visualTestExcludedEventIds.add(eventId); pendingFlowNearIds.delete(eventId); rejectedFlowDirectionIds.delete(eventId); forgetJudgedNote(event);
        return;
      }
      if (result === "hit") endJoinWarmup(event);
    }
    const eventVariant = variantForEvent(event);
    const eventProfile = profileForEvent(event);
    // Resolve the scoring tier before building the truthful judgement record;
    // presentation reads its tier independently of collision result.
    const tier = resolveScoringTier(result, diagnostics, hitDepthHalf, String(eventVariant.rulesetId));
    const judgement = makeJudgement(event, eventVariant, result, diagnostics, evidence, evidenceTimelineMs, timelinePositionMs, shadow, sessionPurpose, tier);
    if (shadow) { shadowJudgements.push(judgement); shadowJudgementsDirty = true; }
    else {
      judgements.push(judgement); judgementsDirty = true;
      forgetJudgedNote(event); addJudgedId(String(event.eventId)); judgedEventIdsDirty = true;
      pendingFlowNearIds.delete(String(event.eventId));
      rejectedFlowDirectionIds.delete(String(event.eventId));
      if (hitDepthHalf !== null) hitDepthHalfByEventId.set(String(event.eventId), hitDepthHalf);
      const scoreVariant = /** @type {DataRecord} */ (truthForEvent(event).scoreVariant ?? eventVariant);
      if (isBoxingColliderRuleset(eventVariant.rulesetId)) updateScore(tier, scoreVariant, eventProfile, scoringSettingsForEvent(event));
      else updateScore(tier, scoreVariant, eventProfile, scoringSettingsForEvent(event), flowColliderSettingsForEvent(event));
    }
  }

  /**
   * Combo multiplier for the current combo count: x1 at combo 0-1 (first hit),
   * x2 at 2-3, x4 at 4-7, x8 at 8+.
   * @param {number} combo
   * @returns {1 | 2 | 4 | 8}
   */
  function comboMultiplier(combo) {
    if (combo >= 8) return 8;
    if (combo >= 4) return 4;
    if (combo >= 2) return 2;
    return 1;
  }

  /**
   * Score a beat with its tier base points times the combo multiplier. Current
   * Flow uses great for real hilt-to-tip contact, almost for narrow noncontact
   * near_timing only at Miss finalization, and miss otherwise. Great, good,
   * and almost keep the combo climbing; miss resets it and ignored leaves
   * the partition untouched. Legacy scoring settings stay
   * for identity stability but are not read for beat scoring.
   * @param {"great" | "good" | "almost" | "miss" | "ignored"} tier
   * @param {DataRecord} scoreVariant @param {DataRecord} scoreProfile @param {DataRecord} settings @param {DataRecord} [colliderSettings]
   */
  function updateScore(tier, scoreVariant, scoreProfile, settings, colliderSettings) {
    const resolvedColliderSettings = isBoxingColliderRuleset(scoreVariant.rulesetId) ? boxingColliderSettings : colliderSettings;
    const current = scorePartition(scoreVariant, scoreProfile, settings, resolvedColliderSettings);
    const next = { ...current };
    if (tier === "miss") { next.misses += 1; next.combo = 0; }
    else if (tier === "great" || tier === "good" || tier === "almost") {
      next.hits += 1;
      next.combo += 1;
      next.score = finiteScore(next.score + TIER_BASE_POINTS[tier] * comboMultiplier(next.combo));
      next.maxCombo = Math.max(next.maxCombo, next.combo);
    }
    else next.ignored += 1;
    commitPartition(next);
  }

  /** Mixed has one live streak, but each chart keeps its own points and outcomes. @param {DataRecord} next */
  function commitPartition(next) {
    const key = String(next.partitionId);
    partitions.set(key, Object.freeze(next)); scorePartitionsDirty = true;
    if (!authoredModePlan) return;
    for (const [id, other] of partitions) {
      if (id !== key && other.combo !== next.combo) {
        partitions.set(id, Object.freeze({ ...other, combo: next.combo, maxCombo: next.maxCombo }));
      }
    }
  }

  /** @param {DataRecord} scoreVariant @param {DataRecord} scoreProfile @param {DataRecord} settings @param {DataRecord} [colliderSettings] */
  function scorePartition(scoreVariant, scoreProfile, settings, colliderSettings = flowColliderSettings) {
    const resolvedColliderSettings = isBoxingColliderRuleset(scoreVariant.rulesetId) ? boxingColliderSettings : colliderSettings;
    const colliderRuleset = scoreVariant.rulesetId === FLOW_COLLIDER_RULESET || isBoxingColliderRuleset(scoreVariant.rulesetId);
    if (colliderRuleset && equipmentConfigIdentityValue === null) throw gameplayError("equipment_config_identity_missing", "Collider score partitions require locked equipment config identity");
    const key = scorePartitionKey(scoreVariant, scoreProfile, settings, resolvedColliderSettings, equipmentConfigIdentityValue, kneeColliderSettings) + (sessionInputKind === "xr" ? "|input:xr" : "");
    const colliderIdentity = scoreVariant.rulesetId === FLOW_COLLIDER_RULESET ? flowColliderSettingsIdentity(resolvedColliderSettings) : null;
    const boxingIdentity = isBoxingColliderRuleset(scoreVariant.rulesetId) ? boxingColliderSettingsIdentity(resolvedColliderSettings) : null;
    const kneeIdentity = scoreVariant.rulesetId === BOXING_KNEE_RULESET ? kneeColliderSettingsIdentity(kneeColliderSettings) : null;
    const equipmentIdentity = !colliderRuleset || equipmentConfigIdentityValue === null ? null : Object.freeze({ schema: "aerobeat/equipment_config_identity", version: 1, algorithm: "sha256", value: equipmentConfigIdentityValue });
    if (partitions.has(key)) return partitions.get(key);
    const streak = authoredModePlan ? partitions.values().next().value : null;
    return Object.freeze({ partitionId: key, variantId: scoreVariant.variantId, chartId: scoreVariant.chartId, rulesetId: scoreVariant.rulesetId, recipeId: scoreVariant.recipeId, modifierIds: scoreVariant.modifierIds, mapHash: scoreVariant.mapHash, scoreIdentityHash: scoreVariant.scoreIdentityHash, profileId: scoreProfile.profileId, profileVersion: scoreProfile.profileVersion, profileHash: scoreProfile.contentHash, profileClass: scoreProfile.class, regenerationRequired: scoreProfile.regenerationRequired, scoringSettings: settings, scoringSettingsIdentity: scoreSettingsIdentity(settings), ...(equipmentIdentity === null ? {} : { equipmentConfigIdentity: equipmentIdentity }), ...(colliderIdentity === null ? {} : { flowColliderSettingsIdentity: colliderIdentity, bombContacts: 0 }), ...(boxingIdentity === null ? {} : { boxingColliderSettingsIdentity: boxingIdentity }), ...(kneeIdentity === null ? {} : { kneeColliderSettingsIdentity: kneeIdentity }), ranked: colliderRuleset ? false : scoreVariant.ranked === true, localOnly: true, hits: 0, misses: 0, ignored: 0, obstacleContacts: 0, score: 0, maxCombo: streak?.maxCombo ?? 0, combo: streak?.combo ?? 0 });
  }

  /** @param {DataRecord} event @returns {readonly string[]} */
  function missDiagnostics(event) {
    if (!latestEvidence) return Object.freeze(["no_input"]);
    if (latestEvidence.calibrationId !== calibrationId) return Object.freeze(["calibration_mismatch"]);
    const age = timestampMs - latestEvidence.measurementTimestampMs;
    if (age < 0 || age > prototypeJudgementDefaults.checkpointFreshnessMs) return Object.freeze(["stale_input"]);
    const match = matchEvent(event, variantForEvent(event), latestEvidence, lastInput);
    return match.diagnostics.length > 0 ? match.diagnostics : Object.freeze(["timing_miss"]);
  }

  /** @param {Readonly<{code: string, message: string}> | null} error */
  function publish(error) {
    snapshot = makeSnapshot(error);
    for (const listener of listeners) notify(listener);
  }

  /** @param {(value: DataRecord) => void} listener */
  function notify(listener) {
    try { listener(snapshot); } catch (error) { try { normalizedOptions.onListenerError?.(error); } catch { /* diagnostics cannot break gameplay */ } }
  }

  /**
   * 14zh3: the published snapshot shares unchanged frozen collections between frames.
   * Each flag is cleared only after its collection is rebuilt, so a publish rebuilds
   * just the collections whose backing state changed and the small per-frame objects.
   * @param {Readonly<{code: string, message: string}> | null} error
   */
  function makeSnapshot(error) {
    if (judgementsDirty) { snapshotJudgements = Object.freeze([...judgements]); judgementsDirty = false; }
    if (shadowJudgementsDirty) { snapshotShadowJudgements = Object.freeze([...shadowJudgements]); shadowJudgementsDirty = false; }
    if (obstacleOutcomesDirty) { snapshotObstacleOutcomes = Object.freeze([...obstacleOutcomes]); obstacleOutcomesDirty = false; }
    if (hazardOutcomesCacheDirty) { snapshotHazardOutcomes = Object.freeze([...hazardOutcomes]); hazardOutcomesCacheDirty = false; }
    if (scorePartitionsDirty) { snapshotScorePartitions = Object.freeze([...partitions.values()].map((entry) => Object.freeze({ ...entry }))); scorePartitionsDirty = false; }
    if (snapshotSafety === null || snapshotSafety.ready !== safetyReady || snapshotSafety.freshCalibrationRequired !== freshCalibrationRequired) snapshotSafety = Object.freeze({ ready: safetyReady, freshCalibrationRequired });
    // A variant is a frozen normalized record, so its identity fixes its public copy.
    if (snapshotVariantSource !== variant) { snapshotVariantSource = variant; snapshotVariant = variant ? publicVariant(variant) : null; }
    const hazardActive = occupiedObstacleIds.size > 0;
    if (snapshotHazardContact === null || snapshotHazardContact.active !== hazardActive || snapshotHazardContact.sinceMs !== hazardContactSinceMs || snapshotHazardContact.releasedAtMs !== hazardContactReleasedAtMs) snapshotHazardContact = Object.freeze({ active: hazardActive, sinceMs: hazardContactSinceMs, releasedAtMs: hazardContactReleasedAtMs });
    if (snapshotWristHistory === null || snapshotWristHistory.left_wrist !== exposedLeftWristHistory || snapshotWristHistory.right_wrist !== exposedRightWristHistory) snapshotWristHistory = Object.freeze({ left_wrist: exposedLeftWristHistory, right_wrist: exposedRightWristHistory });
    if (chartSwapsDirty) { snapshotChartSwaps = Object.freeze([...chartSwaps]); chartSwapsDirty = false; }
    if (activeEventIdsDirty) { snapshotActiveEventIds = Object.freeze([...activeIds].sort(compareCodePoints)); activeEventIdsDirty = false; }
    if (judgedEventIdsDirty) { snapshotJudgedEventIds = Object.freeze(sortedJudgedIds.slice()); judgedEventIdsDirty = false; }
    return Object.freeze({
      schema: "aerobeat/gameplay_coordinator_snapshot", version: 2, serviceId: "aero.gameplay.session", generation,
      session: Object.freeze({ schema: "aerobeat/gameplay_session_snapshot", version: 2, sessionId, state, purpose: sessionPurpose, timestampMs, timelinePositionMs, packageId, chartId: variant?.chartId ?? null, calibrationId: sessionPurpose === "visual_test" ? null : calibrationId, rulesetId: variant?.rulesetId ?? null, recipeId: variant?.recipeId ?? null, ranked: sessionPurpose === "play" && variant?.ranked === true, pauseReason }),
      countdown, safety: snapshotSafety, lease: leaseSnapshot,
      selectedVariant: snapshotVariant, profileIdentity, scoringSettings,
      authoredModePlan: authoredModePlan === null ? null : Object.freeze({ variant: "mixed", currentMode: variant?.mode ?? "flow", cursor: authoredModeCursor, segmentStartMs: authoredModePlan.segments[authoredModeCursor].startMs, nextTransition: /** @type {readonly DataRecord[]} */ (authoredModePlan.plan.transitions)[authoredModeCursor] ?? null }),
      authoredHeadingPlan: authoredHeadingPlan === null ? null : Object.freeze({ variant: authoredHeadingPlan.variant, currentState: authoredHeadingCursor === 0 ? authoredHeadingPlan.initialState : /** @type {readonly DataRecord[]} */ (authoredHeadingPlan.transitions)[authoredHeadingCursor - 1].state, cursor: authoredHeadingCursor, segmentStartMs: authoredHeadingCursor === 0 ? 0 : /** @type {readonly DataRecord[]} */ (authoredHeadingPlan.transitions)[authoredHeadingCursor - 1].cutTimeMs, nextTransition: /** @type {readonly DataRecord[]} */ (authoredHeadingPlan.transitions)[authoredHeadingCursor] ?? null }),
      activeEventIds: snapshotActiveEventIds, judgedEventIds: snapshotJudgedEventIds,
      kneeHandSequences: kneeHandSequenceSnapshot(),
      judgements: snapshotJudgements, shadowJudgements: snapshotShadowJudgements, obstacleOutcomes: snapshotObstacleOutcomes, hazardOutcomes: snapshotHazardOutcomes,
      hazardContact: snapshotHazardContact,
      // 0.0.61 (chgy): per-wrist PRE-push wrist-history for saber orientation.
      // Retained at the top level for authored-direction diagnostics only.
      saberWristHistory: snapshotWristHistory,
      scorePartitions: snapshotScorePartitions, chartSwaps: snapshotChartSwaps, error,
      // Present only for live-entry (radio) sessions or a run that went live, so
      // ordinary playlist snapshots are unchanged.
      ...(liveEntry || liveJoinedAtMs !== null ? { live: liveEntrySnapshot() } : {}),
      ...(joinWarmup || hazardExcludedThroughMs !== null ? { warmup: warmupSnapshot() } : {})
    });
  }

  /** 14zh3: pure uncached build for the regression test; never reads or writes the cache or flags. */
  function buildUncachedSnapshot() {
    return Object.freeze({
      schema: "aerobeat/gameplay_coordinator_snapshot", version: 2, serviceId: "aero.gameplay.session", generation,
      session: Object.freeze({ schema: "aerobeat/gameplay_session_snapshot", version: 2, sessionId, state, purpose: sessionPurpose, timestampMs, timelinePositionMs, packageId, chartId: variant?.chartId ?? null, calibrationId: sessionPurpose === "visual_test" ? null : calibrationId, rulesetId: variant?.rulesetId ?? null, recipeId: variant?.recipeId ?? null, ranked: sessionPurpose === "play" && variant?.ranked === true, pauseReason }),
      countdown, safety: Object.freeze({ ready: safetyReady, freshCalibrationRequired }), lease: leaseSnapshot,
      selectedVariant: variant ? publicVariant(variant) : null, profileIdentity, scoringSettings,
      authoredModePlan: authoredModePlan === null ? null : Object.freeze({ variant: "mixed", currentMode: variant?.mode ?? "flow", cursor: authoredModeCursor, segmentStartMs: authoredModePlan.segments[authoredModeCursor].startMs, nextTransition: /** @type {readonly DataRecord[]} */ (authoredModePlan.plan.transitions)[authoredModeCursor] ?? null }),
      authoredHeadingPlan: authoredHeadingPlan === null ? null : Object.freeze({ variant: authoredHeadingPlan.variant, currentState: authoredHeadingCursor === 0 ? authoredHeadingPlan.initialState : /** @type {readonly DataRecord[]} */ (authoredHeadingPlan.transitions)[authoredHeadingCursor - 1].state, cursor: authoredHeadingCursor, segmentStartMs: authoredHeadingCursor === 0 ? 0 : /** @type {readonly DataRecord[]} */ (authoredHeadingPlan.transitions)[authoredHeadingCursor - 1].cutTimeMs, nextTransition: /** @type {readonly DataRecord[]} */ (authoredHeadingPlan.transitions)[authoredHeadingCursor] ?? null }),
      activeEventIds: Object.freeze([...activeIds].sort(compareCodePoints)), judgedEventIds: Object.freeze([...judgedIds].sort(compareCodePoints)),
      kneeHandSequences: kneeHandSequenceSnapshot(),
      judgements: Object.freeze([...judgements]), shadowJudgements: Object.freeze([...shadowJudgements]), obstacleOutcomes: Object.freeze([...obstacleOutcomes]), hazardOutcomes: Object.freeze([...hazardOutcomes]),
      hazardContact: Object.freeze({ active: occupiedObstacleIds.size > 0, sinceMs: hazardContactSinceMs, releasedAtMs: hazardContactReleasedAtMs }),
      saberWristHistory: Object.freeze({ left_wrist: exposedLeftWristHistory, right_wrist: exposedRightWristHistory }),
      scorePartitions: Object.freeze([...partitions.values()].map((entry) => Object.freeze({ ...entry }))), chartSwaps: Object.freeze([...chartSwaps]), error: null,
      // Present only for live-entry (radio) sessions or a run that went live, so
      // ordinary playlist snapshots are unchanged.
      ...(liveEntry || liveJoinedAtMs !== null ? { live: liveEntrySnapshot() } : {}),
      ...(joinWarmup || hazardExcludedThroughMs !== null ? { warmup: warmupSnapshot() } : {})
    });
  }

  function clearRunTruth() {
    authoredHeadingCursor = 0;
    liveSwapScoreVariant = null; chartSwaps.length = 0; chartSwapsDirty = true;
    authoredEquipmentIdentities.clear();
    if (authoredModePlan) for (const mode of ["flow", "boxing"]) authoredEquipmentIdentities.set(mode, String(/** @type {DataRecord} */ (authoredModePlan.equipmentConfigIdentities[mode]).value));
    runHasPlayed = false; if (!joinPending) joinWarmup = false;
    judgedIds.clear(); sortedJudgedIds.length = 0; obstacleOutcomeIds.clear(); bombOutcomeIds.clear(); colliderCursors = new WeakMap(); obstacleLists = new WeakMap(); judgedEventIdsDirty = true; pendingFlowNearIds.clear(); rejectedFlowDirectionIds.clear(); activeIds.clear(); activeEventIdsDirty = true; judgements.length = 0; judgementsDirty = true; shadowJudgements.length = 0; shadowJudgementsDirty = true; shadowConsumed.clear(); consumedActions.clear(); consumedGuardPunchWindows.clear(); hitDepthHalfByEventId.clear(); flowSliceByEventId.clear(); partitions.clear(); scorePartitionsDirty = true; obstacleStates.clear(); obstacleOutcomes.length = 0; obstacleOutcomesDirty = true; obstacleOutcomesUnsorted = false; finalizedObstacleIds.clear(); occupiedObstacleIds.clear(); hazardContactSinceMs = null; hazardContactReleasedAtMs = null; previousNoseSample = null; lastObstacleSourceIdentity = null; obstacleEpisodeOrdinal = 0; bombStates.clear(); hazardOutcomes.length = 0; hazardOutcomesDirty = false; hazardOutcomesCacheDirty = true; clearColliderSamples(); cancelKneeHandSequences(); leftWristHistory = Object.freeze([]); rightWristHistory = Object.freeze([]); leftPoseHistory = Object.freeze([]); rightPoseHistory = Object.freeze([]); leftWristBaselineRequired = false; rightWristBaselineRequired = false; noseBaselineRequired = false; pendingHazardBreak = false; pendingBombContacts = 0; pendingObstacleContacts = 0; visualTestInteraction = null; lastVisualTestInteractionEpoch = null; visualTestExcludedEventIds.clear(); seekExcludedThroughMs = -1; equipmentConfigIdentityValue = null; frameEquipmentPoses = new Map(); timelinePositionMs = 0; countdownTimelinePositionMs = 0; latestEvidence = null; lastEvidenceFrameId = null; lastEvidenceFrameFrozenTickId = null; lastInput = null; countdown = inactiveCountdown(timestampMs); liveGoPositionMs = null; liveJoinedAtMs = null; liveExcludedThroughMs = null; hazardExcludedThroughMs = null;
    if (authoredModePlan) selectAuthoredSegment(authoredCursorAt(0));
    else synchronizeKneeHandSequences(true);
  }

  /** The reducer's original normalized event owns its full reservation, even after cancellation.
   * @param {DataRecord} event */
  function begunKneeHandReservation(event) {
    const sequence = kneeHandSequences.get(String(event.eventId));
    return sequence?.event === event && timelinePositionMs >= sequence.config.phases.prepareStartMs && timelinePositionMs < sequence.config.phases.recoveryEndMs;
  }
  /** @param {DataRecord} event */
  function shouldPreserveEvent(event) { return Number(event.centerTimestampMs) <= timelinePositionMs || judgedIds.has(String(event.eventId)) || activeIds.has(String(event.eventId)) || begunKneeHandReservation(event); }
  /** @param {DataRecord} event @returns {DataRecord} */
  function truthForEvent(event) {
    const truth = eventTruth.get(event);
    if (!truth) throw gameplayError("event_truth_missing", "Gameplay events require immutable content-generation truth");
    return /** @type {DataRecord} */ (truth);
  }
  /** @param {DataRecord} event @returns {DataRecord} */
  function variantForEvent(event) { return /** @type {DataRecord} */ (truthForEvent(event).variant); }
  /** @param {DataRecord} event @returns {DataRecord} */
  function profileForEvent(event) { return /** @type {DataRecord} */ (truthForEvent(event).profileIdentity); }
  /** @param {DataRecord} event @returns {DataRecord} */
  function scoringSettingsForEvent(event) { return /** @type {DataRecord} */ (truthForEvent(event).scoringSettings); }
  /** @param {DataRecord} event @returns {DataRecord} */
  function flowColliderSettingsForEvent(event) { return /** @type {DataRecord} */ (truthForEvent(event).flowColliderSettings ?? defaultFlowColliderSettings); }
  function boxingColliderSettingsForEvent(event) { return /** @type {DataRecord} */ (truthForEvent(event).boxingColliderSettings ?? defaultBoxingColliderSettings); }
  /** @param {unknown} value @returns {{purpose:AeroGameplaySessionPurpose,recordedPlayReplay:boolean}} */
  function normalizeContentConfigurationOptions(value) {
    if (value === undefined) return { purpose: "play", recordedPlayReplay: false };
    const source = requireDataRecordFields(value, "content_configuration_options_invalid", ["purpose", "recordedPlayReplay"]);
    if (source.purpose !== "play" && source.purpose !== "visual_test") throw gameplayError("content_configuration_purpose_invalid", "Content configuration purpose is invalid");
    const replay = Object.hasOwn(source, "recordedPlayReplay");
    if (replay && (source.recordedPlayReplay !== true || source.purpose !== "visual_test")) throw gameplayError("content_configuration_options_invalid", "Recorded Play replay requires exact visual_test purpose and recordedPlayReplay: true");
    return { purpose: source.purpose, recordedPlayReplay: replay };
  }
  /** @param {unknown} value @returns {AeroGameplaySessionPurpose} */
  function normalizeStartPurpose(value) {
    if (value === undefined) return "play";
    if (!isGameplaySessionStartRequest(value)) throw gameplayError("session_start_request_invalid", "Session start request must satisfy the exact public contract");
    return value.purpose;
  }
  function assertOpen() { if (destroyed) throw gameplayError("service_destroyed", "Gameplay coordinator is destroyed"); }
  function assertConfigured() { assertOpen(); if (!variant || packageId === null) throw gameplayError("content_not_configured", "Gameplay content is not configured"); }
  /** @param {number} value */
  function advanceTimestamp(value) { const next = requireNonNegativeNumber(value, "timestamp_invalid"); if (next < timestampMs) throw gameplayError("timestamp_rollback", "Gameplay timestamps must not roll back"); timestampMs = next; }
}

/** Normalize both ordinary and authored content through the identical existing boundary. @param {unknown} configuration */
function normalizeContentConfiguration(configuration) {
  const prepared = preparedConfigurationEvents(configuration);
  const source = requireRecord(prepared ? { ...configuration, resolvedEvents: [] } : configuration, "content_configuration_invalid", 1500000);
  const nextPackageId = requireString(source.packageId, "content_package_invalid");
  const nextVariant = normalizeVariant(source.selectedVariant);
  const nextEvents = prepared && prepared.key === eventVariantKey(nextVariant) ? collectEvents(prepared.events) : normalizeEvents(prepared ? requireRecord(configuration, "content_configuration_invalid", 1500000).resolvedEvents : source.resolvedEvents, nextVariant);
  const nextProfileIdentity = source.profileIdentity === undefined ? defaultProfileIdentity() : normalizeProfile(source.profileIdentity);
  const nextScoringSettings = source.scoringSettings === undefined ? defaultScoringSettings() : normalizeScoringSettings(source.scoringSettings);
  const nextFlowColliderSettings = normalizeFlowColliderSettings(source.flowColliderSettings, nextVariant);
  const nextBoxingColliderSettings = normalizeBoxingColliderSettings(source.boxingColliderSettings, nextVariant);
  const nextKneeColliderSettings = normalizeKneeColliderSettings(source.kneeColliderSettings, nextVariant);
  if (source.obstaclesEnabled !== undefined && typeof source.obstaclesEnabled !== "boolean") throw gameplayError("content_configuration_invalid", "Obstacles enabled must be boolean");
  const nextObstaclesEnabled = source.obstaclesEnabled !== false;
  const nextShadowVariants = source.shadowVariants === undefined ? Object.freeze([]) : normalizeShadowVariants(source.shadowVariants);
  return Object.freeze({ nextPackageId, nextVariant, nextEvents, nextProfileIdentity, nextScoringSettings, nextFlowColliderSettings, nextBoxingColliderSettings, nextKneeColliderSettings, nextObstaclesEnabled, nextShadowVariants });
}

/** Existing inclusive event windows, including Play's offscreen-safe deadline. @param {DataRecord} event @param {{nextVariant:DataRecord,nextFlowColliderSettings:DataRecord,nextBoxingColliderSettings:DataRecord}} configuration */
function authoredEventSpan(event, configuration) {
  const center = Number(event.centerTimestampMs);
  const ruleset = configuration.nextVariant.rulesetId;
  if (isKneeHandAction(expectedAction(event))) {
    const config = kneeHandConfiguration(event);
    return { startMs: config.phases.prepareStartMs, endMs: config.phases.recoveryEndMs };
  }
  if (configuration.nextVariant.mode === "flow" && (event.type === "obstacle" || event.type === "arc" || event.type === "burst")) return { startMs: Number(event.intervalStartTimestampMs ?? center), endMs: Number(event.intervalEndTimestampMs ?? center) };
  const collider = ruleset === FLOW_COLLIDER_RULESET || isBoxingColliderRuleset(ruleset);
  let windowMs = collider ? Number((ruleset === FLOW_COLLIDER_RULESET ? configuration.nextFlowColliderSettings : configuration.nextBoxingColliderSettings).timingWindowMs) : prototypeJudgementDefaults.timingWindowBeforeMs;
  const action = expectedAction(event);
  if (action === "guard" && typeof event.checkpoint?.timingWindowMs === "number") windowMs = Number(event.checkpoint.timingWindowMs);
  // Legacy measured-leg knees are rejected during normalization; upper-body
  // knee drops already return their full phase span above.
  const note = event.type === "note" || PUNCH_ACTIONS.includes(action);
  const startMs = Math.min(center - windowMs, Number(event.intervalStartTimestampMs ?? center));
  const endMs = Math.max(Number(event.intervalEndTimestampMs ?? center), collider && note ? effectivePlayNoteAfterWindowMs(center, windowMs) : center + windowMs);
  return { startMs, endMs };
}

/** @param {readonly DataRecord[]} sourceEvents @param {string} contentPackageId @param {number} generation @param {DataRecord} sourceVariant @param {DataRecord} sourceProfile @param {DataRecord} sourceScoringSettings @param {DataRecord} sourceFlowColliderSettings @param {DataRecord} [sourceBoxingColliderSettings] @param {DataRecord} [sourceKneeColliderSettings] */
function bindEventTruth(sourceEvents, contentPackageId, generation, sourceVariant, sourceProfile, sourceScoringSettings, sourceFlowColliderSettings, sourceBoxingColliderSettings, sourceKneeColliderSettings) {
  const result = new WeakMap();
  const truth = makeEventTruth(contentPackageId, generation, sourceVariant, sourceProfile, sourceScoringSettings, sourceFlowColliderSettings, sourceBoxingColliderSettings, sourceKneeColliderSettings);
  for (const event of sourceEvents) result.set(event, truth);
  return result;
}
/** @param {string} contentPackageId @param {number} generation @param {DataRecord} sourceVariant @param {DataRecord} sourceProfile @param {DataRecord} sourceScoringSettings @param {DataRecord} sourceFlowColliderSettings @param {DataRecord} [sourceBoxingColliderSettings] @param {DataRecord} [sourceKneeColliderSettings] */
function makeEventTruth(contentPackageId, generation, sourceVariant, sourceProfile, sourceScoringSettings, sourceFlowColliderSettings, sourceBoxingColliderSettings, sourceKneeColliderSettings) { return Object.freeze({ contentPackageId, contentGeneration: generation, variant: sourceVariant, profileIdentity: sourceProfile, scoringSettings: sourceScoringSettings, flowColliderSettings: sourceFlowColliderSettings, boxingColliderSettings: sourceBoxingColliderSettings, kneeColliderSettings: sourceKneeColliderSettings }); }

/** @param {GameplayCoordinatorOptions} options */
function normalizeOptions(options) {
  if (!isPlainRecord(options)) throw gameplayError("gameplay_options_invalid", "Gameplay options must be a plain record");
  const keys = Reflect.ownKeys(options);
  if (keys.some((key) => typeof key !== "string" || !["sessionId", "instanceId", "countdownStepMs", "onListenerError", "reprojectEquipmentPose", "flowSaberGripSlide"].includes(key))) throw gameplayError("gameplay_options_invalid", "Gameplay options contain unknown or symbolic fields");
  /** @type {Record<string, unknown>} */
  const values = {};
  for (const keyValue of keys) {
    const key = /** @type {string} */ (keyValue);
    const descriptor = Object.getOwnPropertyDescriptor(options, key);
    if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) throw gameplayError("gameplay_options_invalid", "Gameplay options cannot contain accessors or hidden fields");
    values[key] = descriptor.value;
  }
  const projector = values.reprojectEquipmentPose;
  if (projector !== undefined && typeof projector !== "function") throw gameplayError("gameplay_options_invalid", "Equipment pose projector must be a function");
  const slide = values.flowSaberGripSlide ?? 0;
  if (typeof slide !== "number" || !Number.isFinite(slide) || Math.abs(slide) > saberCapsuleGeometry.end.x) throw gameplayError("gameplay_options_invalid", "Flow saber grip slide must be a finite number within the saber length");
  const callback = values.onListenerError;
  if (callback !== undefined && typeof callback !== "function") throw gameplayError("gameplay_options_invalid", "Listener error hook must be a function");
  return Object.freeze({ sessionId: values.sessionId === undefined ? `session-${randomToken()}` : requireString(values.sessionId, "session_id_invalid"), instanceId: values.instanceId === undefined ? null : requireString(values.instanceId, "instance_id_invalid"), countdownStepMs: values.countdownStepMs === undefined ? 1000 : positiveNumber(values.countdownStepMs, "countdown_step_invalid"), onListenerError: /** @type {((error: unknown) => void) | undefined} */ (callback), reprojectEquipmentPose: /** @type {import("./equipment-pose-collision.js").ReprojectEquipmentPose | undefined} */ (projector), flowSaberGripSlide: slide });
}

/** @param {unknown} value @returns {VisualTestInteraction} */
function normalizeVisualTestInteraction(value) {
  const record = requireDataRecordFields(value, "visual_test_interaction_invalid", ["schema", "version", "mode", "epoch", "activationTimelineMs"]);
  const required = ["schema", "version", "mode", "epoch", "activationTimelineMs"];
  if (Reflect.ownKeys(record).length !== required.length || required.some((key) => !Object.hasOwn(record, key))) throw gameplayError("visual_test_interaction_invalid", "Visual Test interaction authority requires every exact field");
  if (record.schema !== "aerobeat/visual_test_interaction" || record.version !== 1 || record.mode !== "production_judgement") throw gameplayError("visual_test_interaction_invalid", "Visual Test interaction authority identity is invalid");
  if (!Number.isSafeInteger(record.epoch) || Number(record.epoch) < 0) throw gameplayError("visual_test_interaction_invalid", "Visual Test interaction epoch must be a non-negative safe integer");
  const activationTimelineMs = requireNonNegativeNumber(record.activationTimelineMs, "visual_test_interaction_invalid");
  if (activationTimelineMs > Number.MAX_SAFE_INTEGER) throw gameplayError("visual_test_interaction_invalid", "Visual Test interaction activation exceeds the safe timeline range");
  return Object.freeze({ schema: "aerobeat/visual_test_interaction", version: 1, mode: "production_judgement", epoch: Number(record.epoch), activationTimelineMs });
}

/**
 * Validated frozen copies of an array holding only poses made by createResolvedEquipmentPose, or
 * null when the array must be cloned and checked in full.
 * @param {unknown} value @returns {readonly AeroResolvedEquipmentPose[] | null}
 */
function createdPoseCopies(value) {
  if (!Array.isArray(value) || value.length > 2 || Reflect.ownKeys(value).length !== value.length + 1) return null;
  /** @type {AeroResolvedEquipmentPose[]} */
  const copies = [];
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    const copy = descriptor?.enumerable ? copyCreatedEquipmentPose(descriptor.value) : null;
    if (copy === null) return null;
    copies.push(copy);
  }
  return Object.freeze(copies);
}

/** @param {unknown} value @returns {{positionMs: number, playing: boolean, ended: boolean}} */
function normalizeClock(value) {
  const record = requireDataRecordFields(value, "audio_clock_invalid", ["contextTimeSeconds", "positionSeconds", "durationSeconds", "progress", "playing"]);
  const positionSeconds = requireNonNegativeNumber(record.positionSeconds, "audio_clock_invalid");
  if (record.contextTimeSeconds !== undefined) requireNonNegativeNumber(record.contextTimeSeconds, "audio_clock_invalid");
  const durationSeconds = record.durationSeconds === undefined ? null : requireNonNegativeNumber(record.durationSeconds, "audio_clock_invalid");
  if (record.progress !== undefined && (typeof record.progress !== "number" || !Number.isFinite(record.progress) || record.progress < 0 || record.progress > 1)) throw gameplayError("audio_clock_invalid", "Audio clock progress must be normalized");
  if (typeof record.playing !== "boolean") throw gameplayError("audio_clock_invalid", "Audio clock playing must be boolean");
  const positionMs = positionSeconds * 1000;
  if (!Number.isSafeInteger(positionMs) && (!Number.isFinite(positionMs) || positionMs > Number.MAX_SAFE_INTEGER)) throw gameplayError("audio_clock_invalid", "Audio clock position exceeds safe gameplay range");
  // Natural Web Audio EOF can report a position one floating-point rounding
  // step below its declared duration (and progress just below one). This is
  // numerical precision, not an early stopped clock or a scoring grace period.
  const endRoundingTolerance = durationSeconds === null ? 0 : 4 * Number.EPSILON * Math.max(1, durationSeconds);
  const ended = record.playing === false && ((durationSeconds !== null && durationSeconds > 0 && positionSeconds >= durationSeconds - endRoundingTolerance) || record.progress === 1);
  return Object.freeze({ positionMs, playing: record.playing, ended });
}

/** @type {WeakMap<object, DataRecord>} */
const acceptedLeases = new WeakMap();

/** @param {unknown} value @returns {DataRecord} */
function normalizeLeaseSnapshot(value) {
  const known = typeof value === "object" && value !== null ? acceptedLeases.get(value) : undefined;
  if (known) return known;
  const copy = cloneGameplayData(value, "media_lease_invalid");
  if (!isMediaLeaseSnapshot(copy)) throw gameplayError("media_lease_invalid", "Media lease snapshot does not satisfy the public contract");
  const source = /** @type {DataRecord} */ (value);
  // A fully frozen record cannot change, so the same lease sent every frame is copied and checked once.
  if (Object.isFrozen(source) && Object.isFrozen(source.resources)) acceptedLeases.set(source, /** @type {DataRecord} */ (copy));
  return /** @type {DataRecord} */ (copy);
}

/** @param {unknown} value @returns {DataRecord} */
function normalizeVariant(value) {
  const record = requireRecord(value, "variant_invalid");
  const rulesetId = requireString(record.rulesetId, "ruleset_invalid");
  if (!rulesetIds.includes(/** @type {never} */ (rulesetId)) && rulesetId !== FLOW_COLLIDER_RULESET) throw gameplayError("ruleset_invalid", "Variant ruleset is unsupported");
  const mode = record.mode === "flow" ? "flow" : record.mode === "boxing" ? "boxing" : (() => { throw gameplayError("mode_invalid", "Variant mode is unsupported"); })();
  const recipeId = record.recipeId === null ? null : requireString(record.recipeId, "recipe_invalid");
  if (mode === "flow" && (![FLOW_COLLIDER_RULESET, FLOW_GRID_RULESET].includes(rulesetId) || recipeId !== null)) throw gameplayError("variant_identity_invalid", "Flow variants require a supported Flow ruleset and no conversion recipe");
  if (mode === "boxing" && !isBoxingColliderRuleset(rulesetId) && ((rulesetId.startsWith("flow_grid_") || rulesetId === FLOW_COLLIDER_RULESET) || recipeId === null || !conversionRecipeIds.includes(/** @type {never} */ (recipeId)))) throw gameplayError("variant_identity_invalid", "Boxing variants require a supported Boxing ruleset and conversion recipe");
  const modifierIds = requireStringArray(record.modifierIds ?? [], "modifier_ids_invalid", 32);
  if (modifierIds.includes("no_obstacles") && modifierIds.includes("obstacle_visual_only")) throw gameplayError("modifier_ids_invalid", "Obstacle accessibility modes conflict");
  if (new Set(modifierIds).size !== modifierIds.length || [...modifierIds].sort(compareCodePoints).some((entry, index) => entry !== modifierIds[index]) || modifierIds.some((entry) => !SUPPORTED_MODIFIERS.includes(entry))) throw gameplayError("modifier_ids_invalid", "Modifier identity must be supported, sorted and unique");
  if (typeof record.ranked !== "boolean") throw gameplayError("variant_rank_invalid", "Variant ranked identity must be boolean");
  if (mode !== "flow" && modifierIds.includes("no_bombs")) throw gameplayError("modifier_ids_invalid", "No Bombs is available only for Flow");
  if (modifierIds.includes("one_handed_left") && modifierIds.includes("one_handed_right")) throw gameplayError("modifier_ids_invalid", "Chosen-hand modes conflict");
  if (modifierIds.includes("speed_slow") && modifierIds.includes("speed_fast")) throw gameplayError("modifier_ids_invalid", "Speed modes conflict");
  const runtimeAssist = modifierIds.some((id) => ["no_obstacles", "no_bombs", "obstacle_visual_only", "seated", "one_handed_left", "one_handed_right", "mirror", "speed_slow", "speed_fast"].includes(id));
  if (runtimeAssist && (record.ranked !== false || record.localOnly !== true)) throw gameplayError("variant_rank_invalid", "Runtime modified variants must be unranked and local-only");
  const provenance = record.provenance === undefined ? null : cloneGameplayData(record.provenance);
  if (isPlainRecord(provenance) && provenance.kind === "composite" && record.ranked) throw gameplayError("variant_rank_invalid", "Runtime composite variants must be unranked");
  const mapHash = cloneGameplayData(record.mapHash, "map_hash_invalid");
  const scoreIdentityHash = cloneGameplayData(record.scoreIdentityHash, "score_identity_hash_invalid");
  if (!isContentHash(mapHash) || !isContentHash(scoreIdentityHash)) throw gameplayError("variant_hash_invalid", "Variant map and score identity hashes must satisfy the public content contract");
  return Object.freeze({ variantId: requireString(record.variantId, "variant_id_invalid"), chartId: requireString(record.chartId, "chart_id_invalid"), mode, rulesetId, recipeId, modifierIds, ranked: record.ranked === true, localOnly: record.localOnly === true, mapHash, scoreIdentityHash, provenance });
}

/** A field of an already cloned record. @param {unknown} value @param {string} code @returns {DataRecord} */
function requireClonedRecord(value, code) {
  if (!isPlainRecord(value)) throw gameplayError(code, "Expected a plain record");
  return /** @type {DataRecord} */ (value);
}

/** Every caller passes events from a configuration that requireRecord already copied and froze, so nothing is copied again. @param {unknown} value @param {DataRecord} selectedVariant @returns {readonly DataRecord[]} */
function normalizeEvents(value, selectedVariant) {
  if (!Array.isArray(value) || value.length > 100000) throw gameplayError("content_events_invalid", "Resolved events must be a bounded array");
  return collectEvents(value.map((entry) => normalizeEvent(entry, selectedVariant)));
}

/** One event of an already copied and frozen configuration. @param {unknown} entry @param {DataRecord} selectedVariant @returns {DataRecord} */
function normalizeEvent(entry, selectedVariant) {
  const envelope = requireClonedRecord(entry, "content_event_invalid");
  if (envelope.schema !== "aerobeat/resolved_content_event" || envelope.version !== 3) throw gameplayError("content_event_invalid", "Resolved content events must use version 3");
  const authoredBeat = envelope.authoredBeat === undefined || envelope.authoredBeat === null ? null : requireClonedRecord(envelope.authoredBeat, "authored_beat_invalid");
  if (authoredBeat !== null && ["centerTimestampMs", "intervalStartTimestampMs", "intervalEndTimestampMs", "endTimestampMs"].some((key) => Object.hasOwn(authoredBeat, key))) throw gameplayError("authored_beat_invalid", "Authored beats cannot own resolved timestamps");
  const eventId = requireString(envelope.eventId, "event_id_invalid");
  if (authoredBeat?.eventId !== undefined && authoredBeat.eventId !== eventId) throw gameplayError("event_id_mismatch", "Resolved and authored event IDs must agree");
  const centerTimestampMs = requireNonNegativeNumber(envelope.centerTimestampMs, "event_timestamp_invalid");
  const variantId = envelope.variantId === undefined ? selectedVariant.variantId : requireString(envelope.variantId, "variant_id_invalid");
  const chartId = envelope.chartId === undefined ? selectedVariant.chartId : requireString(envelope.chartId, "chart_id_invalid");
  if (variantId !== selectedVariant.variantId || chartId !== selectedVariant.chartId) throw gameplayError("event_variant_mismatch", "Resolved events must belong to the selected variant and chart");
  if (isKneeHandAction(String(envelope.type)) && (envelope.variantId === undefined || envelope.chartId === undefined)) throw gameplayError("event_variant_mismatch", "Timed knee drops require explicit selected chart and variant binding");
  const event = Object.freeze({ ...envelope, ...(authoredBeat ?? {}), authoredBeat, eventId, centerTimestampMs, variantId, chartId });
  validateEventForVariant(event, selectedVariant);
  return event;
}

/** Checks across the whole chart, then sorts it. @param {readonly DataRecord[]} normalized @returns {readonly DataRecord[]} */
function collectEvents(normalized) {
  const ids = new Set();
  const lineageOwners = new Set();
  const result = [...normalized];
  for (const event of result) {
    if (ids.has(event.eventId)) throw gameplayError("event_id_duplicate", "Resolved event IDs must be unique");
    ids.add(event.eventId);
    for (const sourceId of lineageIds(event)) {
      if (lineageOwners.has(sourceId)) throw gameplayError("event_lineage_invalid", "Source lineage IDs must have one event owner");
      lineageOwners.add(sourceId);
    }
  }
  if (result.filter((event) => event.type === "obstacle" || event.type === "squat" || event.type === "weave_left" || event.type === "weave_right").length > maximumObstaclesPerChart) throw gameplayError("event_obstacle_limit_exceeded", "Obstacle count exceeds the gameplay limit");
  result.sort(eventOrder);
  return Object.freeze(result);
}

/** Events checked ahead by prepareContentEvents, by source event and by its authored beat. @type {WeakMap<object, {key: string, entry: object, event: DataRecord}>} */
const preparedEvents = new WeakMap();

/**
 * Selecting a chart again wraps the same frozen beats in new events: reuse those too when every field is identical.
 * @param {unknown} entry
 */
function preparedEvent(entry) {
  if (entry === null || typeof entry !== "object") return undefined;
  const own = preparedEvents.get(entry);
  if (own) return own;
  if (!Object.isFrozen(entry) || !isPlainRecord(entry)) return undefined;
  const beat = Object.getOwnPropertyDescriptor(entry, "authoredBeat")?.value;
  const prepared = beat !== null && typeof beat === "object" ? preparedEvents.get(beat) : undefined;
  if (!prepared) return undefined;
  const keys = Reflect.ownKeys(entry);
  return keys.length === Reflect.ownKeys(prepared.entry).length && keys.every((key) => {
    const next = Object.getOwnPropertyDescriptor(entry, key), known = Object.getOwnPropertyDescriptor(prepared.entry, key);
    return next && known && next.enumerable && "value" in next && Object.is(next.value, known.value);
  }) ? prepared : undefined;
}

/** Everything about the variant that an event is checked against. @param {DataRecord} variant */
function eventVariantKey(variant) { return JSON.stringify([variant.variantId, variant.chartId, variant.mode, variant.rulesetId, variant.modifierIds]); }

/** @param {unknown} value @returns {boolean} */
function isDeepFrozen(value) {
  if (value === null || typeof value !== "object") return true;
  if (!Object.isFrozen(value)) return false;
  return Reflect.ownKeys(value).every((key) => { const descriptor = Object.getOwnPropertyDescriptor(value, key); return Boolean(descriptor && "value" in descriptor && isDeepFrozen(descriptor.value)); });
}

/** The chart's prepared events, or null unless every one was prepared for the same variant. @param {unknown} configuration */
function preparedConfigurationEvents(configuration) {
  if (!isPlainRecord(configuration)) return null;
  const keys = Reflect.ownKeys(configuration);
  if (keys.some((key) => !("value" in /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(configuration, key))))) return null;
  const entries = configuration.resolvedEvents;
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > 100000) return null;
  const events = [];
  let key = null;
  for (const entry of entries) {
    const prepared = preparedEvent(entry);
    if (!prepared || (key !== null && prepared.key !== key)) return null;
    key = prepared.key; events.push(prepared.event);
  }
  return { key, events };
}

/** @param {DataRecord} event @param {DataRecord} selectedVariant */
function validateEventForVariant(event, selectedVariant) {
  const type = requireString(event.type, "event_type_invalid");
  if (type === "knee_left" || type === "knee_right") throw gameplayError("event_type_invalid", "Legacy measured-leg knee events are unsupported");
  if (isKneeHandAction(type)) {
    if (!((selectedVariant.mode === "flow" && selectedVariant.rulesetId === FLOW_COLLIDER_RULESET) || (selectedVariant.mode === "boxing" && isBoxingColliderRuleset(selectedVariant.rulesetId) && selectedVariant.rulesetId !== BOXING_KNEE_RULESET)) || !selectedVariant.modifierIds.includes("knee_drop_upper_body_v1")) throw gameplayError("knee_hand_variant_invalid", "Knee drops require Flow or Boxing colliders and the upper-body knee modifier");
    if (event.authoredBeat !== null) throw gameplayError("knee_hand_event_invalid", "Timed knee drops cannot contain an authored beat");
    const side = type === "knee_drop_left" ? "left" : "right";
    const placement = requireClonedRecord(event.placement, "knee_hand_placement_invalid");
    if (event.endpointSide !== side || placement.kind !== "calibrated_upper_reach" || placement.side !== side || Reflect.ownKeys(placement).length !== 2) throw gameplayError("knee_hand_placement_invalid", "Knee drop endpoint must match calibrated upper reach side");
    const config = kneeHandConfiguration(event);
    if (event.centerTimestampMs !== config.phases.contactMs || config.phases.prepareStartMs < 0) throw gameplayError("knee_hand_timing_invalid", "Knee drop center must equal its resolved contact time with nonnegative preparation");
    if (event.sourceEventIds !== undefined) {
      const sourceIds = requireStringArray(event.sourceEventIds, "event_lineage_invalid", 256);
      if (new Set(sourceIds).size !== sourceIds.length) throw gameplayError("event_lineage_invalid", "Event lineage IDs must be unique");
    }
    return;
  }
  if (selectedVariant.mode === "flow") {
    if (!["note", "bomb", "obstacle", "arc", "burst"].includes(type)) throw gameplayError("event_type_invalid", "Flow event type is unsupported");
    if (type === "note") {
      if (event.hand !== "left" && event.hand !== "right") throw gameplayError("event_hand_invalid", "Flow notes require a hand");
      requireGridCell(event.placement, "event_placement_invalid");
      if (event.direction !== undefined && flowDirectionName(event.direction) === null) throw gameplayError("event_direction_invalid", "Flow note direction is unsupported");
    } else validateFlowNonNote(event, type);
  } else {
    const action = expectedAction(event);
    if (![...PUNCH_ACTIONS, ...CHECKPOINT_ACTIONS].includes(action)) throw gameplayError("event_type_invalid", "Boxing event type is unsupported");
    if (action === "squat" || action === "weave_left" || action === "weave_right") validateBoxingObstacle(event);
    if (event.modifier === "crossed_guard" || (Array.isArray(event.runtimeModifiers) && event.runtimeModifiers.includes("crossed_guard"))) throw gameplayError("event_modifier_invalid", "Boxing event uses an unsupported modifier");
    if (action === "guard") validateGuardTarget(event);
    if (isBoxingColliderRuleset(selectedVariant.rulesetId)) {
      if (PUNCH_ACTIONS.includes(action)) { const target = requireClonedRecord(event.spatialTarget, "spatial_target_invalid"); requireGridCell(target.targetCell, "spatial_target_invalid"); }
      else if (action !== "guard" && event.checkpoint !== undefined) {
        const checkpoint = requireClonedRecord(event.checkpoint, "checkpoint_invalid");
        if (checkpoint.kind !== "instantaneous" || typeof checkpoint.timingWindowMs !== "number") throw gameplayError("checkpoint_invalid", "Boxing Collider checkpoints must be instantaneous with a timing window");
      }
    } else if (selectedVariant.rulesetId === "boxing_spatial_grid_v1") {
      if (PUNCH_ACTIONS.includes(action)) {
        const target = requireClonedRecord(event.spatialTarget, "spatial_target_invalid");
        requireGridCell(target.targetCell, "spatial_target_invalid");
        if (!Array.isArray(target.acceptedSubcells) || target.acceptedSubcells.length > 48 || target.acceptedSubcells.some((entry) => !Number.isInteger(entry) || entry < 0 || entry > 47)) throw gameplayError("spatial_target_invalid", "Spatial accepted subcells are invalid");
        if (target.sourceCell !== undefined && (!Number.isInteger(target.sourceCell) || Number(target.sourceCell) < -1 || Number(target.sourceCell) > 11)) throw gameplayError("spatial_target_invalid", "Spatial source cell must be the explicit -1 sentinel or a 4x3 grid cell");
        if (target.entryDirection !== undefined && cardinalDirectionName(target.entryDirection) === null) throw gameplayError("spatial_target_invalid", "Spatial entry direction is invalid");
      } else if (action !== "guard") {
        const checkpoint = requireClonedRecord(event.checkpoint, "checkpoint_invalid");
        if (!Array.isArray(checkpoint.noseSafeCells) || checkpoint.noseSafeCells.length > 12 || checkpoint.noseSafeCells.some((entry) => !Number.isInteger(entry) || entry < 0 || entry > 11)) throw gameplayError("checkpoint_invalid", "Checkpoint nose-safe cells are invalid");
      }
    }
  }
  if (event.sourceEventIds !== undefined) {
    const sourceIds = requireStringArray(event.sourceEventIds, "event_lineage_invalid", 256);
    if (new Set(sourceIds).size !== sourceIds.length) throw gameplayError("event_lineage_invalid", "Event lineage IDs must be unique");
  }
}

/** @param {DataRecord} event */
function validateGuardTarget(event) {
  const target = requireClonedRecord(event.guardTarget, "guard_target_invalid");
  const leftCell = requireGridCell(target.leftCell, "guard_target_invalid");
  const rightCell = requireGridCell(target.rightCell, "guard_target_invalid");
  if (Object.hasOwn(target, "crossed") || leftCell % 4 > 1 || rightCell % 4 < 2) throw gameplayError("guard_target_invalid", "Guards require unflagged same-side wrist targets");
}

/** @param {DataRecord} event */
function validateBoxingObstacle(event) {
  validateFlowInterval(event, "event_boxing_obstacle_invalid");
  if (!isObstacleSourceGeometry(event.sourceGeometry) || !isObstacleGameplayGeometry(event.gameplayGeometry) || !isObstacleGridMask(event.gridMask, /** @type {import("@aerobeat/web-contracts/obstacle-contracts").AeroObstacleGameplayGeometry} */ (event.gameplayGeometry))) throw gameplayError("event_boxing_obstacle_invalid", "Boxing obstacle source evidence, normalized gameplay geometry, and derived mask must agree");
  if (!sameNumberArray(event.blockedCells, event.gridMask) || obstacleActionForCells(/** @type {readonly number[]} */ (event.gridMask)) !== event.type) throw gameplayError("event_boxing_obstacle_invalid", "Boxing action and blocked cells must exactly match the normalized derived mask");
  const checkpoint = requireClonedRecord(event.checkpoint, "event_boxing_obstacle_invalid");
  const blocked = /** @type {readonly number[]} */ (event.gridMask);
  const expectedSafeCells = Array.from({ length: 12 }, (_, cell) => cell).filter((cell) => !blocked.includes(cell));
  if (checkpoint.kind !== "instantaneous" || !sameNumberArray(checkpoint.noseSafeCells, expectedSafeCells)) throw gameplayError("event_boxing_obstacle_invalid", "Boxing checkpoint must retain the exact instantaneous normalized safe-cell complement");
}

/** @param {readonly number[]} cells */
function obstacleActionForCells(cells) { let left=0,right=0; for(const cell of cells) cell%4<=1?left+=1:right+=1; return left>right?"weave_right":right>left?"weave_left":"squat"; }
/** @param {unknown} left @param {unknown} right */
function sameNumberArray(left, right) { return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((value, index) => Number.isInteger(value) && value === right[index]); }

/** @param {DataRecord} event @param {string} type */
function validateFlowNonNote(event, type) {
  if (type === "bomb") { requireGridCell(event.placement, "event_placement_invalid"); return; }
  if (type === "obstacle") {
    validateFlowInterval(event, "event_obstacle_invalid");
    if (!isObstacleSourceGeometry(event.sourceGeometry) || !isObstacleGameplayGeometry(event.gameplayGeometry) || !isObstacleGridMask(event.gridMask, /** @type {import("@aerobeat/web-contracts/obstacle-contracts").AeroObstacleGameplayGeometry} */ (event.gameplayGeometry))) throw gameplayError("event_obstacle_invalid", "Obstacle source evidence, normalized gameplay geometry, and derived mask must agree");
    return;
  }
  if (type === "arc") {
    validateFlowInterval(event, "event_arc_invalid");
    requireGridCell(event.startPlacement, "event_arc_invalid");
    requireGridCell(event.endPlacement, "event_arc_invalid");
    if (event.startDirection !== undefined) requireFlowSourceDirection(event.startDirection, "event_arc_invalid");
    if (event.endDirection !== undefined) requireFlowSourceDirection(event.endDirection, "event_arc_invalid");
    return;
  }
  validateFlowInterval(event, "event_burst_invalid");
  requireGridCell(event.placement, "event_burst_invalid");
  requireGridCell(event.tailPlacement, "event_burst_invalid");
  if (event.direction !== undefined) requireFlowSourceDirection(event.direction, "event_burst_invalid");
  if (!Number.isInteger(event.checkpointCount) || Number(event.checkpointCount) < 1 || Number(event.checkpointCount) > 4096) throw gameplayError("event_burst_invalid", "Flow burst checkpoint count must be a positive bounded integer");
}

/**
 * Canonical content-runtime interval envelopes own `endTimestampMs`. Legacy direct
 * flattened events without `authoredBeat` remain compatible as instantaneous ignored
 * checkpoints when that field is absent; if direct callers provide it, it is validated.
 * @param {DataRecord} event @param {string} code
 */
function validateFlowInterval(event, code) {
  const canonicalEnvelope = event.authoredBeat !== null;
  if (event.intervalStartTimestampMs === undefined || event.intervalEndTimestampMs === undefined) {
    if (canonicalEnvelope) throw gameplayError(code, "Canonical Flow interval events require start/end timestamps");
    return;
  }
  const startTimestampMs = requireNonNegativeNumber(event.intervalStartTimestampMs, code);
  const endTimestampMs = requireNonNegativeNumber(event.intervalEndTimestampMs, code);
  if (endTimestampMs > 86_400_000) throw gameplayError(code, "Flow interval end timestamp cannot exceed 24 hours");
  if (startTimestampMs !== Number(event.centerTimestampMs) || endTimestampMs <= startTimestampMs) throw gameplayError(code, "Flow interval timestamps must have positive duration and start at center");
  if (!canonicalEnvelope) return;
  const authoredBeat = requireClonedRecord(event.authoredBeat, code);
  const startBeat = requireNonNegativeNumber(authoredBeat.start, code);
  const endBeat = requireNonNegativeNumber(authoredBeat.end, code);
  if (endBeat <= startBeat) throw gameplayError(code, "Flow authored interval requires positive duration");
}

/** @param {unknown} value @param {string} code */
function requireFlowSourceDirection(value, code) {
  if (Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 8) return;
  if (typeof value === "string" && bodyGridDirections.includes(/** @type {import("@aerobeat/web-contracts").AeroBodyGridDirection} */ (value))) return;
  throw gameplayError(code, "Flow source direction is unsupported");
}

/** @param {unknown} value @returns {DataRecord} */
function normalizeProfile(value) {
  const record = requireRecord(value, "profile_identity_invalid");
  if (!isPrototypeTuningIdentity(record) || record.class !== "between_run_ruleset") throw gameplayError("profile_identity_invalid", "Profile identity does not satisfy the gameplay tuning contract for a between-run ruleset");
  return record;
}

/** @param {unknown} value @returns {DataRecord} */
function normalizeScoringSettings(value) {
  const record = requireDataRecordFields(value, "scoring_settings_invalid", ["comboBonusPerHit", "hitPoints", "missPenalty"]);
  if (Reflect.ownKeys(record).length !== 3) throw gameplayError("scoring_settings_invalid", "Scoring settings require every exact field");
  return Object.freeze({ comboBonusPerHit: boundedScoreNumber(record.comboBonusPerHit), hitPoints: boundedScoreNumber(record.hitPoints), missPenalty: boundedScoreNumber(record.missPenalty) });
}
/** @param {unknown} value */
function boundedScoreNumber(value) { if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) throw gameplayError("scoring_settings_invalid", "Scoring settings must be finite values from 0 through 100"); return Object.is(value, -0) ? 0 : value; }

/** @param {unknown} value @param {DataRecord} selectedVariant @returns {DataRecord} */
function normalizeFlowColliderSettings(value, selectedVariant) {
  if (selectedVariant.rulesetId !== FLOW_COLLIDER_RULESET) {
    if (value !== undefined) throw gameplayError("flow_collider_settings_invalid", "Flow Collider settings require the Flow Colliders ruleset");
    return defaultFlowColliderSettings;
  }
  try { return createFlowColliderSettings(value); }
  catch (error) { throw gameplayError("flow_collider_settings_invalid", error instanceof Error ? error.message : "Flow Collider settings are invalid"); }
}

/** @param {unknown} value @param {DataRecord} selectedVariant @returns {DataRecord} */
function normalizeBoxingColliderSettings(value, selectedVariant) {
  if (!isBoxingColliderRuleset(selectedVariant.rulesetId)) {
    if (value !== undefined) throw gameplayError("boxing_collider_settings_invalid", "Boxing Collider settings require the Boxing Colliders ruleset");
    return defaultBoxingColliderSettings;
  }
  try { return createBoxingColliderSettings(value); }
  catch (error) { throw gameplayError("boxing_collider_settings_invalid", error instanceof Error ? error.message : "Boxing Collider settings are invalid"); }
}

/** @param {unknown} value @param {DataRecord} selectedVariant @returns {DataRecord} */
function normalizeKneeColliderSettings(value, selectedVariant) {
  if (selectedVariant.rulesetId !== BOXING_KNEE_RULESET) {
    if (value !== undefined) throw gameplayError("knee_collider_settings_invalid", "Knee settings require the distinct knee ruleset");
    return defaultKneeColliderSettings;
  }
  try { return createKneeColliderSettings(value); }
  catch (error) { throw gameplayError("knee_collider_settings_invalid", error instanceof Error ? error.message : "Knee settings are invalid"); }
}

/** @param {unknown} value @returns {readonly DataRecord[]} */
function normalizeShadowVariants(value) {
  if (!Array.isArray(value) || value.length > 4) throw gameplayError("shadow_variants_invalid", "Shadow variants must be a bounded array");
  return Object.freeze(value.map((entry) => { const record = requireRecord(entry, "shadow_variant_invalid"); const normalized = normalizeVariant(record); const resolvedEvents = normalizeEvents(record.resolvedEvents ?? [], normalized); return Object.freeze({ ...normalized, resolvedEvents }); }));
}

/** @param {unknown} value @returns {readonly DataRecord[]} */
function normalizeStraightQualifications(value) {
  const entries = cloneGameplayData(value, "straight_qualifications_invalid", 64);
  if (!Array.isArray(entries) || entries.length > 2) throw gameplayError("straight_qualifications_invalid", "Straight qualifications must be a bounded array");
  const hands = new Set();
  return Object.freeze(entries.map((entryValue) => {
    const entry = requireRecord(entryValue, "straight_qualification_invalid");
    const hand = entry.hand === "left" || entry.hand === "right" ? entry.hand : (() => { throw gameplayError("straight_qualification_invalid", "Straight qualification hand is invalid"); })();
    if (hands.has(hand)) throw gameplayError("straight_qualification_invalid", "Straight qualification hands must be unique");
    hands.add(hand);
    if (typeof entry.semanticQualified !== "boolean" || typeof entry.spatialQualified !== "boolean") throw gameplayError("straight_qualification_invalid", "Straight qualification flags must be boolean");
    const semanticStartTimestampMs = entry.semanticStartTimestampMs === null ? null : requireNonNegativeNumber(entry.semanticStartTimestampMs, "straight_qualification_invalid");
    const spatialStartTimestampMs = entry.spatialStartTimestampMs === null ? null : requireNonNegativeNumber(entry.spatialStartTimestampMs, "straight_qualification_invalid");
    const semanticDurationMs = requireNonNegativeNumber(entry.semanticDurationMs, "straight_qualification_invalid");
    const spatialDurationMs = requireNonNegativeNumber(entry.spatialDurationMs, "straight_qualification_invalid");
    if ((entry.semanticQualified && semanticStartTimestampMs === null) || (entry.spatialQualified && spatialStartTimestampMs === null)) throw gameplayError("straight_qualification_invalid", "Qualified straight evidence requires a measured start timestamp");
    if (!Array.isArray(entry.acceptedSubcellColumns) || entry.acceptedSubcellColumns.length > 8 || entry.acceptedSubcellColumns.some((column) => !Number.isInteger(column) || column < 0 || column > 7) || new Set(entry.acceptedSubcellColumns).size !== entry.acceptedSubcellColumns.length) throw gameplayError("straight_qualification_invalid", "Accepted subcell columns are invalid");
    return Object.freeze({ hand, semanticStartTimestampMs, semanticDurationMs, semanticQualified: entry.semanticQualified, spatialStartTimestampMs, spatialDurationMs, spatialQualified: entry.spatialQualified, acceptedSubcellColumns: Object.freeze([...entry.acceptedSubcellColumns]) });
  }));
}

/** @param {AeroGameplayEvidenceSnapshot} evidence */
function validateEvidenceIdentity(evidence) {
  if (new Set(evidence.activeBoxingActions).size !== evidence.activeBoxingActions.length) throw gameplayError("input_evidence_invalid", "Active Boxing action IDs must be unique");
  const anchorIds = evidence.anchors.map((anchor) => anchor.anchor);
  if (new Set(anchorIds).size !== anchorIds.length) throw gameplayError("input_evidence_invalid", "Measured anchor IDs must be unique");
  const entryIds = evidence.entries.map((entry) => entry.anchor);
  if (new Set(entryIds).size !== entryIds.length) throw gameplayError("input_evidence_invalid", "Measured entry anchor IDs must be unique");
}

/** @param {DataRecord} event @param {DataRecord | null} selectedVariant @param {AeroGameplayEvidenceSnapshot} evidence @param {DataRecord | null} input */
function matchEvent(event, selectedVariant, evidence, input) {
  const diagnostics = [];
  const rulesetId = String(selectedVariant?.rulesetId ?? FLOW_COLLIDER_RULESET);
  if (rulesetId.startsWith("flow_grid_")) return matchFlow(event, evidence);
  const action = expectedAction(event);
  if (!evidence.activeBoxingActions.includes(/** @type {never} */ (action))) diagnostics.push("no_input");
  if (action.startsWith("straight_") && rulesetId === "boxing_semantic_track_v1") {
    const hand = action.endsWith("_right") ? "right" : "left";
    const qualifications = Array.isArray(input?.straightQualifications) ? input.straightQualifications : [];
    const qualification = qualifications.find((entry) => isPlainRecord(entry) && entry.hand === hand);
    const start = isPlainRecord(qualification) && typeof qualification.semanticStartTimestampMs === "number" ? qualification.semanticStartTimestampMs : null;
    const qualified = isPlainRecord(qualification) && qualification.semanticQualified === true && start !== null && evidence.measurementTimestampMs - start >= prototypeJudgementDefaults.straightQualificationMs;
    if (!qualified) diagnostics.push("qualification_too_short");
  }
  if (rulesetId === "boxing_spatial_grid_v1") matchSpatial(event, action, evidence, input, diagnostics);
  return Object.freeze({ hit: diagnostics.length === 0, diagnostics: Object.freeze(diagnostics) });
}

/** @param {DataRecord} event @param {AeroGameplayEvidenceSnapshot} evidence */
function matchFlow(event, evidence) {
  const hand = event.hand === "right" ? "right" : "left";
  const anchorName = `${hand}_wrist`;
  const anchor = evidence.anchors.find((entry) => entry.anchor === anchorName);
  const diagnostics = [];
  const placement = requireGridCell(event.placement, "event_placement_invalid");
  if (!anchor || anchor.cell !== placement) diagnostics.push("wrong_cell");
  const entry = evidence.entries.find((candidate) => candidate.anchor === anchorName && candidate.toCell === placement);
  if (event.direction === undefined) {
    if (!entry) diagnostics.push("no_input");
  } else {
    const direction = flowDirectionName(event.direction);
    if (!entry || direction === null || entry.direction !== direction) diagnostics.push("wrong_direction");
  }
  return Object.freeze({ hit: diagnostics.length === 0, diagnostics: Object.freeze(diagnostics) });
}

/** @param {DataRecord} event @param {string} action @param {AeroGameplayEvidenceSnapshot} evidence @param {DataRecord | null} input @param {string[]} diagnostics */
function matchSpatial(event, action, evidence, input, diagnostics) {
  if (PUNCH_ACTIONS.includes(action)) {
    const hand = action.endsWith("_right") ? "right" : "left";
    const anchor = evidence.anchors.find((entry) => entry.anchor === `${hand}_wrist`);
    const target = isPlainRecord(event.spatialTarget) ? event.spatialTarget : null;
    if (!anchor || !target) { diagnostics.push("wrong_cell"); return; }
    const accepted = Array.isArray(target.acceptedSubcells) ? target.acceptedSubcells : [];
    const targetCell = requireGridCell(target.targetCell, "spatial_target_invalid");
    if (accepted.length > 0 && !accepted.includes(anchor.subcell)) diagnostics.push("wrong_subcell");
    else if (anchor.cell !== targetCell) diagnostics.push("wrong_cell");
    if (target.entryDirection !== undefined) {
      // -1 is the explicit "no start cell" sentinel (0.1.1 own-side hooks are direction-only).
      const sourceCell = target.sourceCell === undefined || target.sourceCell === -1 ? null : requireGridCell(target.sourceCell, "spatial_target_invalid");
      const direction = cardinalDirectionName(target.entryDirection);
      if (!evidence.entries.some((entry) => entry.anchor === `${hand}_wrist` && entry.toCell === targetCell && (sourceCell === null || entry.fromCell === sourceCell) && entry.direction === direction)) diagnostics.push("wrong_direction");
    }
    if (action.startsWith("straight_")) {
      const qualifications = Array.isArray(input?.straightQualifications) ? input.straightQualifications : [];
      const qualification = qualifications.find((entry) => isPlainRecord(entry) && entry.hand === hand);
      const start = isPlainRecord(qualification) && typeof qualification.spatialStartTimestampMs === "number" ? qualification.spatialStartTimestampMs : null;
      const qualified = isPlainRecord(qualification) && qualification.spatialQualified === true && start !== null && evidence.measurementTimestampMs - start >= prototypeJudgementDefaults.straightQualificationMs;
      if (!qualified) diagnostics.push("qualification_too_short");
    }
  } else if (action === "guard") {
    const target = isPlainRecord(event.guardTarget) ? event.guardTarget : null;
    const left = evidence.anchors.find((entry) => entry.anchor === "left_wrist");
    const right = evidence.anchors.find((entry) => entry.anchor === "right_wrist");
    if (!target || !left || !right || left.cell !== target.leftCell || right.cell !== target.rightCell) diagnostics.push("wrong_cell");
  } else if (CHECKPOINT_ACTIONS.includes(action) && isPlainRecord(event.checkpoint) && Array.isArray(event.checkpoint.noseSafeCells)) {
    const nose = evidence.anchors.find((entry) => entry.anchor === "nose");
    // Only the squat's fractional lower row can be both mask-safe and inside
    // the wall. Use the same inclusive nose/geometry point test as the red edge,
    // while retaining the authored safe-cell gate and weave semantics.
    const squatContacts = action === "squat" && nose && nose.valid === true && isPlainRecord(event.gameplayGeometry) &&
      pointContactsObstacle(event, Object.freeze({ songTimeMs: Number(event.intervalStartTimestampMs), sx: 4 * nose.x - 0.5, sy: 2.5 - 3 * nose.y }));
    if (!nose || !event.checkpoint.noseSafeCells.includes(nose.cell) || squatContacts) diagnostics.push("wrong_cell");
  }
}

/** @param {DataRecord} event @param {DataRecord | null} selectedVariant @param {"hit" | "miss" | "ignored"} result @param {readonly string[]} diagnostics @param {AeroGameplayEvidenceSnapshot | null} evidence @param {number | null} evidenceTimelineMs @param {number} committedTimelinePositionMs @param {boolean} shadow @param {AeroGameplaySessionPurpose} sessionPurpose @param {"great" | "good" | "almost" | "miss" | "ignored"} tier @returns {AeroGameplayJudgement} */
function makeJudgement(event, selectedVariant, result, diagnostics, evidence, evidenceTimelineMs, committedTimelinePositionMs, shadow, sessionPurpose, tier) {
  const rulesetId = /** @type {import("@aerobeat/web-contracts").AeroRulesetId} */ (selectedVariant?.rulesetId ?? FLOW_COLLIDER_RULESET);
  const recipeId = /** @type {import("@aerobeat/web-contracts").AeroConversionRecipeId | null} */ (selectedVariant?.recipeId ?? null);
  const center = Number(event.centerTimestampMs);
  return /** @type {AeroGameplayJudgement} */ (Object.freeze({ schema: "aerobeat/gameplay_judgement", version: 2, sessionPurpose, eventId: String(event.eventId), rulesetId, recipeId, result, beatCenterTimestampMs: center, committedTimelinePositionMs, evidenceTimestampMs: evidence ? evidence.measurementTimestampMs : null, timingOffsetMs: evidenceTimelineMs === null ? null : evidenceTimelineMs - center, diagnostics: Object.freeze(/** @type {import("@aerobeat/web-contracts").AeroJudgementDiagnosticCode[]} */ ([...diagnostics])), shadow, tier }));
}

/** @param {string} action */
function isKneeHandAction(action) { return action === "knee_drop_left" || action === "knee_drop_right"; }

/** Runtime-only geometry/tolerances; canonical hands and phases cannot be shadowed.
 * @param {DataRecord} event
 */
function kneeHandConfiguration(event) {
  const settings = requireRecord(event.kneeHandSequence, "knee_hand_configuration_invalid");
  const keys = ["trails", "holdDurationMs", "contactToleranceMs", "freshnessMs", "maxSampleGapMs", "minimumConfidence", "acquisitionRadius", "pathRadius", "terminalRadius", "maxProgressStep", "backtrackTolerance", "terminalProgress"];
  if (Reflect.ownKeys(settings).length !== keys.length || keys.some(key => !Object.hasOwn(settings, key))) throw gameplayError("knee_hand_configuration_invalid", "Knee hand sequence requires exact runtime geometry/tolerances, without duplicate hands or phases");
  const phases = requireRecord(event.phases, "knee_hand_timing_invalid");
  const phaseKeys = ["prepareStartMs", "holdStartMs", "descentStartMs", "contactMs", "recoveryEndMs"];
  if (Reflect.ownKeys(phases).length !== phaseKeys.length || phaseKeys.some(key => !Object.hasOwn(phases, key))) throw gameplayError("knee_hand_timing_invalid", "Knee drop requires exact resolved phase times");
  try { return createKneeHandSequenceConfig(/** @type {import("./knee-hand-sequence.js").SequenceConfig} */ ({ ...settings, hands: event.hands, phases })); }
  catch (error) { throw gameplayError("knee_hand_configuration_invalid", error instanceof Error ? error.message : "Invalid knee hand sequence"); }
}
/** @param {DataRecord} event */
function expectedAction(event) { return typeof event.type === "string" ? event.type : "note"; }
/** Bombs, walls and body checkpoints: things to avoid, never to hit. @param {DataRecord} event */
function isHazardEvent(event) { const action = expectedAction(event); return action === "bomb" || action === "obstacle" || action === "squat" || action === "weave_left" || action === "weave_right"; }
/** @param {DataRecord} event */
function eventCategory(event) { const action = expectedAction(event); return PUNCH_ACTIONS.includes(action) ? "punch" : action === "guard" ? "guard" : "checkpoint"; }
/** @param {DataRecord} event */
function lineageIds(event) { return Array.isArray(event.sourceEventIds) ? event.sourceEventIds.filter((entry) => typeof entry === "string") : []; }
/** @param {unknown} ids */
function canonicalIds(ids) { return Array.isArray(ids) ? [...ids].map(String).sort(compareCodePoints).join(",") : ""; }
/** @param {DataRecord} left @param {DataRecord} right */
function eventOrder(left, right) { return Number(left.centerTimestampMs) - Number(right.centerTimestampMs) || compareCodePoints(String(left.eventId), String(right.eventId)); }
/** @param {unknown} value @param {string} code */
function positiveNumber(value, code) { const number = requireNonNegativeNumber(value, code); if (number <= 0) throw gameplayError(code, "Expected a positive number"); return number; }
function defaultProfileIdentity() { return Object.freeze({ schema: "aerobeat/prototype_tuning_identity", version: 1, profileId: "aero.gameplay.prototype.default", profileVersion: "1", contentHash: "0".repeat(64), class: "between_run_ruleset", regenerationRequired: false }); }
function defaultScoringSettings() { return Object.freeze({ comboBonusPerHit: 0, hitPoints: 1, missPenalty: 0 }); }
/** @param {DataRecord} settings */
function scoreSettingsIdentity(settings) { return `scoring-v1:${JSON.stringify(settings.hitPoints)},${JSON.stringify(settings.missPenalty)},${JSON.stringify(settings.comboBonusPerHit)}`; }
/** @param {number} value */
function finiteScore(value) { if (!Number.isFinite(value) || value < 0) throw gameplayError("score_value_invalid", "Score arithmetic must remain finite and non-negative"); return Object.is(value, -0) ? 0 : value; }
/** @param {DataRecord} variant @param {DataRecord} profile @param {DataRecord} settings @param {DataRecord} [colliderSettings] @param {string | null} [equipmentIdentity] @param {DataRecord} [kneeSettings] */
function scorePartitionKey(variant, profile, settings, colliderSettings = defaultFlowColliderSettings, equipmentIdentity = null, kneeSettings = defaultKneeColliderSettings) { const mapHash = isPlainRecord(variant.mapHash) && typeof variant.mapHash.value === "string" ? variant.mapHash.value : "unhashed"; const scoreHash = isPlainRecord(variant.scoreIdentityHash) && typeof variant.scoreIdentityHash.value === "string" ? variant.scoreIdentityHash.value : "unhashed"; const colliderRuleset = variant.rulesetId === FLOW_COLLIDER_RULESET || isBoxingColliderRuleset(variant.rulesetId); return [variant.variantId, variant.chartId, variant.mode, variant.rulesetId, variant.recipeId ?? "none", [...variant.modifierIds].join(","), variant.ranked ? "ranked" : "unranked", mapHash, scoreHash, profile.profileId, profile.profileVersion, profile.contentHash, profile.class, profile.regenerationRequired ? "regenerate" : "live", scoreSettingsIdentity(settings), ...(colliderRuleset ? [`equipment-config-sha256:${equipmentIdentity ?? "missing"}`] : []), ...(variant.rulesetId === FLOW_COLLIDER_RULESET ? [flowColliderSettingsIdentity(colliderSettings)] : variant.rulesetId === BOXING_COLLIDER_RULESET ? [boxingColliderSettingsIdentity(colliderSettings)] : variant.rulesetId === BOXING_KNEE_RULESET ? [boxingColliderSettingsIdentity(colliderSettings), kneeColliderSettingsIdentity(kneeSettings)] : [])].join("|"); }
/** @param {DataRecord} variant */
function publicVariant(variant) { return Object.freeze({ variantId: variant.variantId, chartId: variant.chartId, mode: variant.mode, rulesetId: variant.rulesetId, recipeId: variant.recipeId, modifierIds: variant.modifierIds, ranked: variant.ranked, localOnly: variant.localOnly, mapHash: variant.mapHash, scoreIdentityHash: variant.scoreIdentityHash, provenance: variant.provenance }); }
/** @param {"three" | "two" | "one" | "complete" | "cancelled"} state @param {AeroCountdownReason | null} reason @param {number | null} value @param {number} timestampMs @param {string | null} calibrationId */
function countdownSnapshot(state, reason, value, timestampMs, calibrationId) { return Object.freeze({ schema: "aerobeat/countdown_snapshot", version: 1, state, reason, value, timestampMs, gameplayTimeFrozen: state !== "complete", calibrationId }); }
/** @param {number} timestampMs */
function inactiveCountdown(timestampMs) { return Object.freeze({ schema: "aerobeat/countdown_snapshot", version: 1, state: "inactive", reason: null, value: null, timestampMs, gameplayTimeFrozen: true, calibrationId: null }); }
/** @param {unknown} value */
function boundedReason(value) { return typeof value === "string" && value.length > 0 && value.length <= 128 ? value : "manual"; }
/** @type {readonly import("@aerobeat/web-contracts").AeroBodyGridDirection[]} */
const BEAT_SABER_FLOW_DIRECTIONS = Object.freeze(["up", "down", "left", "right", "up-left", "up-right", "down-left", "down-right"]);
/** @type {readonly ("up" | "down" | "left" | "right")[]} */
const CARDINAL_DIRECTIONS = Object.freeze(["up", "down", "left", "right"]);
/** @param {unknown} value @returns {import("@aerobeat/web-contracts").AeroBodyGridDirection | null} */
function flowDirectionName(value) {
  if (Number.isInteger(value) && Number(value) >= 0 && Number(value) < BEAT_SABER_FLOW_DIRECTIONS.length) return BEAT_SABER_FLOW_DIRECTIONS[Number(value)] ?? null;
  return typeof value === "string" && bodyGridDirections.includes(/** @type {import("@aerobeat/web-contracts").AeroBodyGridDirection} */ (value)) ? /** @type {import("@aerobeat/web-contracts").AeroBodyGridDirection} */ (value) : null;
}
/** @param {unknown} value @returns {"up" | "down" | "left" | "right" | null} */
function cardinalDirectionName(value) {
  if (Number.isInteger(value) && Number(value) >= 0 && Number(value) < CARDINAL_DIRECTIONS.length) return CARDINAL_DIRECTIONS[Number(value)] ?? null;
  return typeof value === "string" && CARDINAL_DIRECTIONS.includes(/** @type {"up" | "down" | "left" | "right"} */ (value)) ? /** @type {"up" | "down" | "left" | "right"} */ (value) : null;
}
/** @param {unknown} value @param {string} code */
function requireGridCell(value, code) { if (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 11) throw gameplayError(code, "Expected a 4x3 grid cell"); return Number(value); }
/**
 * Shared tier base points: current Flow contact anywhere in the eligible window
 * is great = 100; bounded noncontact near_timing finalized as almost = 50;
 * a distant miss is miss = 0. Boxing's good tier remains unchanged.
 * @type {Readonly<Record<"great" | "good" | "almost" | "miss" | "ignored", number>>}
 */
const TIER_BASE_POINTS = Object.freeze({ great: 100, good: 50, almost: 50, miss: 0, ignored: 0 });
function randomToken() { const bytes = new Uint32Array(2); if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes); else { bytes[0] = Math.floor(Math.random() * 0xffffffff); bytes[1] = Math.floor(Math.random() * 0xffffffff); } return `${bytes[0].toString(16)}${bytes[1].toString(16)}`; }
