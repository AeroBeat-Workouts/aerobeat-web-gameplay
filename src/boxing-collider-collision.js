// @ts-check

import { Sha256 } from "@aerobeat/web-hash";
import {
  aeroGuardCountModes,
  aeroRowReachBounds,
  boxingColliderRowY,
  defaultGuardCountMode,
  isBoxingColliderSetupFields,
  normalizeBoxingColliderSetupFields
} from "@aerobeat/web-contracts";
import {
  defaultFlowColliderSettings,
  flowColliderSettingsBounds,
  isContinuousColliderSegment,
  matchesAuthoredDirection,
  MINIMUM_SABER_DIRECTION_TRAVEL,
  targetCenterForPlacement
} from "./flow-collider-collision.js";
import { gloveGeometry } from "@aerobeat/web-contracts/equipment-contracts";

/** @typedef {Readonly<Record<string, unknown>>} DataRecord */
/**
 * The exact collider settings record for boxing_collider_v1. It reuses the
 * Flow Colliders collider profile (radius / authored-direction toggle /
 * tolerance / timing window) and adds the run-gated row-reach fractions and
 * the guard count mode.
 *
 * @typedef {Readonly<{schema:string,version:1,algorithm:"swept_athlete_plane_v1",colliderRadius:number,enforceAuthoredDirection:boolean,directionToleranceDegrees:number,timingWindowMs:number,topRowReachWU:number,bottomRowReachWU:number,guardCountMode:"collision"|"gesture",colliderVisible:boolean,colliderScale:number,colliderDepthForward:number,colliderDepthBackward:number,colliderDepthBackwardAthleteFacing:boolean,wristBombColliderScale?:number,bombScale?:number}>} BoxingColliderSettings
 */
/**
 * Godot guard-gesture port thresholds, mirroring the GUARD_DEFAULT_* names in
 * aerobeat-input-camera-tracking/src/detectors/pose_detector_substrate.gd.
 *
 * @typedef {Readonly<{enabled:boolean,maxWristSeparationX:number,maxWristSeparationY:number,maxWristNoseDistance:number}>} GuardGestureConfig
 */

/** Godot GUARD_DEFAULT_MAX_WRIST_SEPARATION_X. */
export const GUARD_DEFAULT_MAX_WRIST_SEPARATION_X = 0.20;
/** Godot GUARD_DEFAULT_MAX_WRIST_SEPARATION_Y. */
export const GUARD_DEFAULT_MAX_WRIST_SEPARATION_Y = 0.12;
/** Godot GUARD_DEFAULT_MAX_WRIST_NOSE_DISTANCE. */
export const GUARD_DEFAULT_MAX_WRIST_NOSE_DISTANCE = 0.15;
/** Config-hook shape for the guard gesture port; wired from the guard profile config when available. */
export const defaultGuardGestureConfig = Object.freeze({ enabled: true, maxWristSeparationX: GUARD_DEFAULT_MAX_WRIST_SEPARATION_X, maxWristSeparationY: GUARD_DEFAULT_MAX_WRIST_SEPARATION_Y, maxWristNoseDistance: GUARD_DEFAULT_MAX_WRIST_NOSE_DISTANCE });

/** Exact own-keys contract of a normalized reach + guard-mode setup record. */
export const BOXING_COLLIDER_SETUP_KEYS = Object.freeze(["topRowReachWU", "bottomRowReachWU", "guardCountMode"]);
/** Row reach bounds (min/max/default tuples) for the two reach settings. */
export const boxingColliderReachBounds = aeroRowReachBounds;
/** The two guard count modes, from contracts. */
export const boxingGuardCountModes = aeroGuardCountModes;

const LEGACY_SETTING_KEYS = Object.freeze(["schema", "version", "algorithm", "colliderRadius", "enforceAuthoredDirection", "directionToleranceDegrees", "timingWindowMs", "topRowReachWU", "bottomRowReachWU", "guardCountMode"]);
const PRE_VISIBILITY_SETTING_KEYS = Object.freeze([...LEGACY_SETTING_KEYS, "colliderScale", "colliderDepthForward", "colliderDepthBackward"]);
const VISIBLE_SETTING_KEYS = Object.freeze([...PRE_VISIBILITY_SETTING_KEYS, "colliderVisible"]);
const SETTING_KEYS = Object.freeze([...VISIBLE_SETTING_KEYS, "wristBombColliderScale"]);

/** Exact default settings: Flow Colliders profile + reach 0.25/0.25 + collision guards. */
export const defaultBoxingColliderSettings = Object.freeze({
  ...defaultFlowColliderSettings,
  colliderDepthBackwardAthleteFacing: true,
  topRowReachWU: 0.25,
  bottomRowReachWU: 0.25,
  guardCountMode: "collision"
});

/**
 * Construct one exact immutable Boxing Collider settings record. Omission of
 * reach/guard fields selects the 0.25/0.25 + collision defaults; supplied
 * values must provide every field as own enumerable data with no
 * extras/accessors.
 *
 * @param {unknown} [value]
 * @returns {BoxingColliderSettings}
 */
export function createBoxingColliderSettings(value = defaultBoxingColliderSettings) {
  if (value === null || typeof value !== "object" || Array.isArray(value) || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) throw new TypeError("Boxing Collider settings must be a plain record");
  const keys = Reflect.ownKeys(value);
  const baseKeys = keys.filter((key) => key !== "colliderDepthBackwardAthleteFacing" && key !== "bombScale");
  const oldKeys = baseKeys.includes("wristBombColliderScale") ? SETTING_KEYS : baseKeys.length === LEGACY_SETTING_KEYS.length ? LEGACY_SETTING_KEYS : baseKeys.length === PRE_VISIBILITY_SETTING_KEYS.length ? PRE_VISIBILITY_SETTING_KEYS : VISIBLE_SETTING_KEYS;
  const exactKeys = [...oldKeys, ...(keys.includes("colliderDepthBackwardAthleteFacing") ? ["colliderDepthBackwardAthleteFacing"] : []), ...(keys.includes("bombScale") ? ["bombScale"] : [])];
  if (keys.length !== exactKeys.length || keys.some((key) => typeof key !== "string" || !exactKeys.includes(key))) throw new TypeError("Boxing Collider settings require every exact field and no extras");
  /** @type {Record<string, unknown>} */ const record = {};
  for (const key of exactKeys) { const descriptor = Object.getOwnPropertyDescriptor(value, key); if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) throw new TypeError("Boxing Collider settings cannot contain accessors or hidden fields"); record[key] = descriptor.value; }
  if (record.schema !== "aerobeat/flow_collider_settings" || record.version !== 1 || record.algorithm !== "swept_athlete_plane_v1" || typeof record.enforceAuthoredDirection !== "boolean") throw new TypeError("Boxing Collider settings require the exact v1 algorithm contract");
  const setup = normalizeReachAndGuardMode({ topRowReachWU: record.topRowReachWU, bottomRowReachWU: record.bottomRowReachWU, guardCountMode: record.guardCountMode });
  const colliderRadius = boundedSetting(record.colliderRadius, flowColliderSettingsBounds.colliderRadius, "collider radius");
  const directionToleranceDegrees = boundedSetting(record.directionToleranceDegrees, flowColliderSettingsBounds.directionToleranceDegrees, "direction tolerance");
  const timingWindowMs = boundedSetting(record.timingWindowMs, flowColliderSettingsBounds.timingWindowMs, "timing window");
  if (record.colliderVisible !== undefined && typeof record.colliderVisible !== "boolean") throw new TypeError("Boxing Collider visibility must be boolean");
  const colliderVisible = record.colliderVisible === true;
  if (keys.includes("colliderDepthBackwardAthleteFacing") && typeof record.colliderDepthBackwardAthleteFacing !== "boolean") throw new TypeError("Boxing Collider rear direction must be boolean");
  const colliderDepthBackwardAthleteFacing = typeof record.colliderDepthBackwardAthleteFacing === "boolean" ? record.colliderDepthBackwardAthleteFacing : true;
  const colliderScale = nonnegativeDepth(record.colliderScale ?? 1, "collider scale");
  const wristBombColliderScale = boundedSetting(record.wristBombColliderScale ?? 1, flowColliderSettingsBounds.wristBombColliderScale, "wrist bomb collider scale");
  const bombScale = boundedSetting(keys.includes("bombScale") ? record.bombScale : 1, flowColliderSettingsBounds.bombScale, "bomb scale");
  const colliderDepthForward = nonnegativeDepth(record.colliderDepthForward ?? 1, "forward depth");
  const colliderDepthBackward = nonnegativeDepth(record.colliderDepthBackward ?? 1, "backward depth");
  return Object.freeze({ schema: "aerobeat/flow_collider_settings", version: 1, algorithm: "swept_athlete_plane_v1", colliderRadius, enforceAuthoredDirection: record.enforceAuthoredDirection, directionToleranceDegrees, timingWindowMs, topRowReachWU: setup.topRowReachWU, bottomRowReachWU: setup.bottomRowReachWU, guardCountMode: setup.guardCountMode, colliderVisible, colliderScale, colliderDepthForward, colliderDepthBackward, colliderDepthBackwardAthleteFacing, ...(record.wristBombColliderScale === undefined ? {} : { wristBombColliderScale }), ...(keys.includes("bombScale") ? { bombScale } : {}) });
}

/** @param {unknown} value @param {Readonly<{minimum:number,maximum:number}>} bounds @param {string} label */
function boundedSetting(value, bounds, label) { if (typeof value !== "number" || !Number.isFinite(value) || value < bounds.minimum || value > bounds.maximum) throw new RangeError(`Boxing Collider ${label} is outside its bounded range`); return Object.is(value, -0) ? 0 : value; }

/** @param {unknown} value @param {string} label */
function nonnegativeDepth(value, label) { if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new RangeError(`Boxing Collider ${label} must be finite and nonnegative`); return Object.is(value, -0) ? 0 : value; }

/**
 * Normalized reach + guard-mode setup with defaults applied, rejecting any
 * present-but-invalid field.
 *
 * @param {unknown} value
 * @returns {Readonly<{topRowReachWU:number,bottomRowReachWU:number,guardCountMode:"collision"|"gesture"}>}
 */
export function normalizeReachAndGuardMode(value) {
  const normalized = normalizeBoxingColliderSetupFields(value ?? {});
  if (normalized === null) throw new TypeError("Boxing Collider reach/guard-mode fields are invalid");
  return normalized;
}

/**
 * Exact reach + guard-mode + collider-profile identity for the Boxing Collider
 * score partition. Mirrors flowColliderSettingsIdentity over the full ordered
 * settings field list.
 *
 * @param {unknown} settings
 * @returns {string}
 */
export function boxingColliderSettingsIdentity(settings) { const exact = createBoxingColliderSettings(settings); const legacy = exact.colliderScale === 1 && exact.colliderDepthForward === 1 && exact.colliderDepthBackward === 1; const baseKeys = legacy ? LEGACY_SETTING_KEYS : PRE_VISIBILITY_SETTING_KEYS; const keys = exact.colliderDepthBackwardAthleteFacing === true ? baseKeys : [...baseKeys, "colliderDepthBackwardAthleteFacing"]; return `sha256:${new Sha256().update(JSON.stringify([...keys, ...(Number(exact.wristBombColliderScale ?? 1) === 1 ? [] : ["wristBombColliderScale"]), ...(Number(exact.bombScale ?? 1) === 1 ? [] : ["bombScale"])].map((key) => key === "bombScale" ? [key, exact[key]] : exact[key]))).digestHex()}`; }

/**
 * Judge-plane target center for a Boxing Collider placement. The X is the
 * canonical column center; the Y comes from the shared contracts
 * reach-row mapping (row 0 = top) so the judge and the presentation use
 * one truth.
 *
 * @param {number} placement
 * @param {Readonly<{topRowReachWU:number,bottomRowReachWU:number}>} reach
 * @returns {Readonly<{x:number,y:number}>}
 */
export function boxingColliderTargetCenter(placement, reach) {
  return Object.freeze({ x: targetCenterForPlacement(placement).x, y: boxingColliderRowY(boxerRowForPlacement(placement), reach).worldY });
}

/**
 * Shared live target Y for judging and presentation. Invalid/missing placement
 * selects the middle tier; omitted spacing preserves flattened family heights.
 * The caller supplies validated height tuning (as accepted by the coordinator).
 * @param {unknown} placement
 * @param {"straight"|"hook"|"uppercut"|"guard"|"knee"} family
 * @param {Readonly<{shoulderWorldY:number,offsets:Readonly<Record<"straight"|"hook"|"uppercut"|"guard"|"knee",number>>,tierSpacingWorldUnits?:number,rowReach?:Readonly<{topRowReachWU:number,bottomRowReachWU:number}>}>} tuning
 * @returns {number}
 */
export function boxingTargetHeightWorldY(placement, family, tuning) {
  if (Object.hasOwn(tuning, "rowReach") && Object.hasOwn(tuning, "tierSpacingWorldUnits")) throw new TypeError("Boxing height tuning cannot combine rowReach and tierSpacingWorldUnits");
  const row = typeof placement === "number" && Number.isInteger(placement) && placement >= 0 && placement <= 11 ? Math.floor(placement / 4) : 1;
  const rowDelta = tuning.rowReach === undefined
    ? (1 - row) * (tuning.tierSpacingWorldUnits ?? 0)
    : boxingColliderRowY(/** @type {0 | 1 | 2} */ (row), tuning.rowReach).worldY - 1;
  return tuning.shoulderWorldY + tuning.offsets[family] + rowDelta;
}

/**
 * The canonical top-down grid row (0 = top, 1 = center, 2 = bottom) for a
 * 4x3 placement, matching the grid model row=floor(cell/4).
 *
 * @param {number} placement
 * @returns {0 | 1 | 2}
 */
export function boxerRowForPlacement(placement) {
  if (!Number.isInteger(placement) || placement < 0 || placement > 11) throw new RangeError("Boxing Collider placement must be a 4x3 grid cell");
  return /** @type {0 | 1 | 2} */ (Math.floor(placement / 4));
}

/**
 * Resolve the authored direction name for direction-enforced Boxing punch
 * families. Uppercuts are always "up"; hooks swing toward the body midline
 * (left hook to the right, right hook to the left) onto a target on the
 * punching hand's own side (0.1.1), mirroring the converter spatialTarget. Straights are ALWAYS overlap-only and resolve to undefined.
 *
 * @param {string} action
 * @returns {"up" | "left" | "right" | undefined}
 */
export function boxingAuthoredDirection(action) {
  if (action === "uppercut_left" || action === "uppercut_right") return "up";
  if (action === "hook_left") return "right";
  if (action === "hook_right") return "left";
  return undefined;
}

/**
 * Guard gesture port of pose_detector_substrate.gd _process_guard, evaluated
 * on web normalized camera/preview landmarks (MediaPipe y-down). All of:
 * the two wrist separations within threshold, both wrists within the nose
 * distance, and each wrist above its own elbow. The Godot y-up comparison
 * `wrist.y >= elbow.y` becomes `wrist.y <= elbow.y` in the web y-down frame.
 *
 * @param {{leftWrist:DataRecord,rightWrist:DataRecord,nose:DataRecord,leftElbow:DataRecord,rightElbow:DataRecord}} landmarks
 * @param {GuardGestureConfig} [config]
 * @returns {boolean}
 */
export function guardGestureSatisfied(landmarks, config = defaultGuardGestureConfig) {
  const point = (anchor) => {
    const value = /** @type {unknown} */ (anchor);
    if (value === null || typeof value !== "object") return null;
    const record = /** @type {DataRecord} */ (value);
    if (record.valid === false) return null;
    const x = record.x; const y = record.y;
    if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    return Object.freeze({ x, y });
  };
  if (config.enabled === false) return false;
  const leftWrist = point(landmarks.leftWrist); const rightWrist = point(landmarks.rightWrist); const nose = point(landmarks.nose);
  const leftElbow = point(landmarks.leftElbow); const rightElbow = point(landmarks.rightElbow);
  if (leftWrist === null || rightWrist === null || nose === null || leftElbow === null || rightElbow === null) return false;
  const wristsCloseX = Math.abs(leftWrist.x - rightWrist.x) <= config.maxWristSeparationX;
  const wristsCloseY = Math.abs(leftWrist.y - rightWrist.y) <= config.maxWristSeparationY;
  const leftWristAboveElbow = leftWrist.y <= leftElbow.y;
  const rightWristAboveElbow = rightWrist.y <= rightElbow.y;
  const leftWristNearNose = Math.hypot(leftWrist.x - nose.x, leftWrist.y - nose.y) <= config.maxWristNoseDistance;
  const rightWristNearNose = Math.hypot(rightWrist.x - nose.x, rightWrist.y - nose.y) <= config.maxWristNoseDistance;
  return wristsCloseX && wristsCloseY && leftWristAboveElbow && rightWristAboveElbow && leftWristNearNose && rightWristNearNose;
}

/**
 * Read one valid normalized anchor (x, y in [0,1]) from measured evidence.
 *
 * @param {DataRecord} evidence
 * @param {string} anchorName
 * @returns {{x:number,y:number} | null}
 */
export function measuredGuardAnchor(evidence, anchorName) {
  if (evidence.provenance !== "measured" || !Array.isArray(evidence.anchors)) return null;
  const anchor = /** @type {DataRecord | undefined} */ (evidence.anchors.find((entry) => entry && typeof entry === "object" && /** @type {DataRecord} */ (entry).anchor === anchorName));
  if (!anchor || anchor.valid !== true) return null;
  if (typeof anchor.confidence !== "number" || anchor.confidence < 0.5) return null;
  if (typeof anchor.x !== "number" || typeof anchor.y !== "number" || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y) || anchor.x < 0 || anchor.x > 1 || anchor.y < 0 || anchor.y > 1) return null;
  if (anchor.calibrationId !== evidence.calibrationId || anchor.measurementTimestampMs !== evidence.measurementTimestampMs) return null;
  return Object.freeze({ x: anchor.x, y: anchor.y });
}

/**
 * Guard gesture evaluation directly on a measured evidence snapshot. Returns
 * null when the evidence is missing or non-measured (the caller treats that
 * as "no gesture this frame"); otherwise the exact five-condition port.
 *
 * @param {DataRecord | null} evidence
 * @param {GuardGestureConfig} [config]
 * @param {"left_wrist" | "right_wrist"} [singleRole] Chart-selected wrist; no pair separation applies.
 * @returns {boolean | null}
 */
export function guardGestureFromEvidence(evidence, config = defaultGuardGestureConfig, singleRole) {
  if (evidence === null || typeof evidence !== "object") return null;
  if (evidence.provenance !== "measured" || !Array.isArray(evidence.anchors) || typeof evidence.calibrationId !== "string") return null;
  if (singleRole) {
    const wrist = measuredGuardAnchor(evidence, singleRole);
    const elbow = measuredGuardAnchor(evidence, singleRole === "left_wrist" ? "left_elbow" : "right_elbow");
    const nose = measuredGuardAnchor(evidence, "nose");
    return config.enabled && wrist !== null && elbow !== null && nose !== null && wrist.y <= elbow.y &&
      Math.hypot(wrist.x - nose.x, wrist.y - nose.y) <= config.maxWristNoseDistance;
  }
  return guardGestureSatisfied({
    leftWrist: measuredGuardAnchor(/** @type {DataRecord} */ (evidence), "left_wrist"),
    rightWrist: measuredGuardAnchor(/** @type {DataRecord} */ (evidence), "right_wrist"),
    nose: measuredGuardAnchor(/** @type {DataRecord} */ (evidence), "nose"),
    leftElbow: measuredGuardAnchor(/** @type {DataRecord} */ (evidence), "left_elbow"),
    rightElbow: measuredGuardAnchor(/** @type {DataRecord} */ (evidence), "right_elbow")
  }, config);
}

/**
 * 0.0.61 (GATE 1): boxing hit detection. The glove box (shared
 * `gloveGeometry`, half-extents x/y in the z=0 judge plane, +0.05 grid-facing
 * offset out-of-plane) REPLACES the wrist-sample-in-inflated-box test. A
 * punch or guard side is HIT when the glove box OVERLAPS the 1x1 reach-row
 * target box within the inclusive timing window. Overlap-only semantics are
 * preserved (F3: straights remain hand-attribute-only, no hand
 * qualification); the boundary shifts by up to half a glove dimension versus
 * the retired 0.375+radius footprint.
 *
 * @param {Readonly<{centerTimestampMs:number,x:number,y:number}>} target
 * @param {Readonly<{songTimeMs:number,sx:number,sy:number}>} sample
 * @param {number} timingWindowMs
 * @returns {boolean}
 */
export function gloveBoxContactsBoxingTarget(target, sample, timingWindowMs) {
  if (sample.songTimeMs < Number(target.centerTimestampMs) - timingWindowMs || sample.songTimeMs > Number(target.centerTimestampMs) + timingWindowMs) return false;
  return sample.sx - gloveGeometry.x < target.x + 0.5 && sample.sx + gloveGeometry.x > target.x - 0.5 && sample.sy - gloveGeometry.y < target.y + 0.5 && sample.sy + gloveGeometry.y > target.y - 0.5;
}

/**
 * Boxing punch direction check: applies the authored-direction tolerance
 * check to the enforced families; straights always pass (overlap-only).
 * Retained for the direction-gated families even though the contact detector
 * is now the per-frame glove volume: the prior/current continuity segment is
 * still the motion authority for the authored-direction tolerance.
 *
 * @param {string} action
 * @param {Readonly<{songTimeMs:number,measurementTimestampMs:number,sourceFrameId:string,sourceIdentity:string,calibrationId:string,sx:number,sy:number}> | null} first
 * @param {Readonly<{songTimeMs:number,measurementTimestampMs:number,sourceFrameId:string,sourceIdentity:string,calibrationId:string,sx:number,sy:number}>} second
 * @param {boolean} enforceAuthoredDirection
 * @param {number} directionToleranceDegrees
 * @returns {boolean}
 */
export function matchesBoxingAuthoredDirection(action, first, second, enforceAuthoredDirection, directionToleranceDegrees) {
  const direction = boxingAuthoredDirection(action);
  if (direction === undefined) return true;
  if (enforceAuthoredDirection !== true) return true;
  if (direction === "left" || direction === "right") return hookSwingsInward(direction, first, second);
  return matchesAuthoredDirection(direction, first, second, directionToleranceDegrees);
}

/**
 * 0.1.1 (m5ix.23, ShadowBoxr): hook targets sit on the punching hand's own side, so a hook is
 * judged by swing direction only: the glove's inward component (toward the body midline: +X for
 * the left hand, -X for the right) must be at least this share of its motion (about a +/-66 degree
 * cone). Forward or vertical motion inside the cone is fine; there is no start-cell requirement.
 */
export const boxingHookInwardShare = 0.4;

/** @param {"left" | "right"} direction @param {Readonly<{songTimeMs:number,measurementTimestampMs:number,sourceFrameId:string,sourceIdentity:string,calibrationId:string,sx:number,sy:number}> | null} first @param {Readonly<{songTimeMs:number,measurementTimestampMs:number,sourceFrameId:string,sourceIdentity:string,calibrationId:string,sx:number,sy:number}>} second */
function hookSwingsInward(direction, first, second) {
  if (first === null || !isContinuousColliderSegment(first, second)) return false;
  const dx = second.sx - first.sx, dy = second.sy - first.sy, length = Math.hypot(dx, dy);
  if (length < MINIMUM_SABER_DIRECTION_TRAVEL) return false;
  return (direction === "right" ? dx : -dx) >= boxingHookInwardShare * length;
}

/**
 * The exact reach-row target center table for a placement at the given reach
 * values. Exposed for renderer/judge identity tests.
 *
 * @param {number} placement
 * @param {Readonly<{topRowReachWU:number,bottomRowReachWU:number}>} reach
 * @returns {Readonly<{row:0|1|2,worldY:number,athleteY:number,x:number}>}
 */
export function boxingColliderReachRowForPlacement(placement, reach) {
  const row = boxerRowForPlacement(placement);
  const center = boxingColliderTargetCenter(placement, reach);
  return Object.freeze({ row, worldY: center.y, athleteY: boxingColliderRowY(row, reach).athleteY, x: center.x });
}

/**
 * @param {unknown} value
 * @returns {value is Readonly<{topRowReachWU:number,bottomRowReachWU:number,guardCountMode:"collision"|"gesture"}>}
 */
export function isBoxingColliderSetup(value) { return isBoxingColliderSetupFields(value); }
