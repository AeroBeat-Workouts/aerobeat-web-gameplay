// @ts-check

import { serviceIds } from "@aerobeat/web-contracts";

export { createAeroGameplaySessionCoordinator } from "./session-coordinator.js";
export { authoredDirectionCone, createFlowColliderSettings, defaultFlowColliderSettings, flowColliderSettingsBounds, flowColliderSettingsIdentity, flowNoteCellBox, gloveBoxContactsBoxingTarget, maximumColliderJudgementAgeMs, maximumColliderSampleFreshnessMs, maximumColliderSampleGapMs, MINIMUM_SABER_DIRECTION_TRAVEL, saberCapsuleContactsFlowTarget, saberDirectionFromWristHistory, targetCenterForPlacement, xrFlowRowY } from "./flow-collider-collision.js";
export { boxingTargetHeightWorldY, boxingAuthoredDirection, boxingHookInwardShare, boxingColliderReachRowForPlacement, boxingColliderReachBounds, boxingColliderSettingsIdentity, boxingColliderTargetCenter, boxerRowForPlacement, boxingGuardCountModes, BOXING_COLLIDER_SETUP_KEYS, createBoxingColliderSettings, defaultBoxingColliderSettings, defaultGuardGestureConfig, GUARD_DEFAULT_MAX_WRIST_NOSE_DISTANCE, GUARD_DEFAULT_MAX_WRIST_SEPARATION_X, GUARD_DEFAULT_MAX_WRIST_SEPARATION_Y, guardGestureFromEvidence, guardGestureSatisfied, isBoxingColliderSetup, measuredGuardAnchor, matchesBoxingAuthoredDirection, normalizeReachAndGuardMode } from "./boxing-collider-collision.js";
export { createKneeHandSequenceConfig, createKneeHandSequenceState, advanceKneeHandSequence, getKneeHandSequenceView } from "./knee-hand-sequence.js";
export { createKneeColliderSettings, defaultKneeColliderSettings, kneeColliderSettingsIdentity, kneePadContactsBoxingTarget, kneePadRadiusWu } from "./knee-collider-collision.js";
export { effectivePlayNoteAfterWindowMs, equipmentPoseAnchorEpsilonWu, equipmentPoseContractsCommit, resolvedGloveObbContactsBoxingTarget, resolvedSaberCapsuleContactsFlowTarget } from "./equipment-pose-collision.js";
export { athleteRatingConstants, athleteRatingKeys, athleteScore, blendScore, createDifficultyController, expectedHitRate, guardSongRating, inflateIdle, newRating, sectionResult, songSummary, targetLevel, updateRating } from "./athlete-rating.js";
export { chartSeamEventType, chartSeamGridToleranceMs, chartSeamRules, findChartSeam, renameSplicedEvent, spliceChartEvents } from "./chart-seam.js";
export { canonicalPrototypeProfileJson, createAeroPrototypeProfileRegistry, sha256PrototypeProfileHex } from "./prototype-profile-registry.js";

/** @type {"aero.gameplay"} */
export const aeroGameplayPackageId = "aero.gameplay";

/** @type {"aero.gameplay.session"} */
export const aeroGameplaySessionServiceId = serviceIds.gameplaySession;

/** @type {readonly ["flow", "boxing"]} */
export const aeroGameplayModeIds = Object.freeze(["flow", "boxing"]);

export const aeroGameplaySessionCapabilities = Object.freeze({
  authoritativeAudioClock: true,
  calibratedInputOnly: true,
  trackingSafetyPause: true,
  frozenCountdown: true,
  explicitPausedClockSynchronization: true,
  liveEntry: true,
  flowGrid: true,
  flowColliders: true,
  semanticTrackBoxing: true,
  spatialGridBoxing: true,
  colliderBoxing: true,
  kneeColliderBoxing: true,
  futureVariantSwap: true,
  liveChartSwap: true,
  diagnosticShadows: true,
  prototypeProfileRegistry: true,
  deterministicProfileBundles: true,
  visualTestSession: true,
  commitmentTimedJudgements: true,
  localPrototypeScoresOnly: true,
  publicLeaderboards: false
});
