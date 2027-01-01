// @ts-check

import { colliderSettingsDefaults, isPointInsideColliderBounds, resolveColliderBounds, resolveGloveColliderParts, resolveSaberColliderParts, equipmentEulerDegreesToQuaternion, multiplyEquipmentQuaternions, slerpEquipmentQuaternionShortest, createResolvedEquipmentPose, interpolateResolvedEquipmentPoses, equipmentPoseDerived, keepEquipmentPoseDerived, vectorLength2, vectorLength3 } from "@aerobeat/web-contracts";
import { authoredDirectionCone, flowNoteCellBox, xrFlowRowY } from "./flow-collider-collision.js";

/** @typedef {Readonly<Record<string, unknown>>} DataRecord */
/** @typedef {Readonly<{x:number,y:number}>} Point2 */
/** @typedef {import("@aerobeat/web-contracts").AeroResolvedEquipmentPose} ResolvedPose */
/** @typedef {"front" | "back"} HitDepthHalf */
/** @typedef {(pose: ResolvedPose, context: Readonly<{timestampMs:number,tangent:Readonly<{x:number,y:number,z:number}>}>) => ResolvedPose} ReprojectEquipmentPose */

/** Settled contracts revision whose resolved-pose semantics this judge consumes. */
export const equipmentPoseContractsCommit = "a1c1fbc2a51bdc2eb0c63dc3a2b46ae2dd4f2296";
/** Tight XY agreement required between a resolved pose anchor and measured wrist. */
export const equipmentPoseAnchorEpsilonWu = 1e-6;

/**
 * A beat approaches from future -Z, crosses the equipment judge plane at its
 * center timestamp, then exits through the past +Z face. Contracts owns the
 * world-Z volume: offset milliseconds multiplied by 0.006 world units/ms.
 * Flow note timing uses the independent base window regardless of saber reach.
 * Inclusive faces remain hittable; only strict back-face crossing misses.
 * @param {number} centerTimestampMs
 * @param {number} songTimeMs
 * @param {number} timingWindowMs
 */
export function beatInsideColliderDepth(centerTimestampMs, songTimeMs, timingWindowMs) {
  const bounds = resolveColliderBounds({ mode: "flow", center: { x: 0, y: 0, z: 0 }, halfWidth: 1, halfHeight: 1, settings: colliderSettingsDefaults.flow, timingWindowMs, speedWuPerMs: 0.006 });
  return isPointInsideColliderBounds({ x: 0, y: 0, z: (songTimeMs - centerTimestampMs) * 0.006 }, bounds);
}

/** @param {number} centerTimestampMs @param {number} timingWindowMs @param {number} [depthBackward] Boxing-only timing factor; Flow calls without it. */
export function colliderBackFaceTimestampMs(centerTimestampMs, timingWindowMs, depthBackward = 1) {
  return centerTimestampMs + timingWindowMs * depthBackward;
}

/**
 * Play-only note deadline: the complete pinned note must pass the
 * canonical athlete camera (Z=5, pitched down 5 degrees) before a full miss.
 * At 0.006 WU/ms, +1000ms places its center at Z=6, conservatively past
 * the pinned shape's -0.15 Z extent at maximum 2x scale. Flow saber reach
 * does not change its note deadline; Boxing retains its depth timing factor.
 * This is not a public collider bound;
 * bombs, guards, and checkpoints retain their original windows.
 * @param {number} centerTimestampMs
 * @param {number} timingWindowMs
 * @param {number} [depthBackward] Boxing-only timing factor; Flow omits it.
 */
export function effectivePlayNoteAfterWindowMs(centerTimestampMs, timingWindowMs, depthBackward = 1) {
  return Math.max(colliderBackFaceTimestampMs(centerTimestampMs, timingWindowMs, depthBackward), centerTimestampMs + 1000);
}

/**
 * Test the pose-axis Flow saber reach after projection into judge XY.
 * Local-axis roll leaves projection unchanged; out-of-plane tilt shortens it.
 * @param {DataRecord} event
 * @param {unknown} pose
 * @param {number} songTimeMs
 * @param {number} timingWindowMs
 * @param {{scale?:number,depthForward?:number,depthBackward?:number,depthBackwardAthleteFacing?:boolean}} [volume]
 */
export function resolvedSaberCapsuleContactsFlowTarget(event, pose, songTimeMs, timingWindowMs, volume = {}) {
  const box = flowNoteCellBox(event);
  const bounds = resolveTargetColliderBounds("flow", { x: box.centerX, y: box.centerY }, { x: box.halfX, y: box.halfY }, timingWindowMs);
  if (!isPointInsideColliderBounds({ x: box.centerX, y: box.centerY, z: (songTimeMs - Number(event.centerTimestampMs)) * 0.006 }, bounds)) return false;
  const parts = resolveSaberColliderParts(pose, volume);
  if (volume.scale === 0) return false;
  return parts.some((capsule) => segmentContactsRectangle(capsule.start, capsule.end, bounds, capsule.radius));
}

/**
 * Intersect the flat-ended rotating 3D glove cylinder with the authored note
 * rectangle at its moving Z. Timing eligibility is independent of cylinder depth.
 * @param {Readonly<{centerTimestampMs:number,x:number,y:number}>} target
 * @param {unknown} pose
 * @param {number} songTimeMs
 * @param {number} timingWindowMs
 * @param {{scale?:number,depthForward?:number,depthBackward?:number,depthBackwardAthleteFacing?:boolean}} [volume]
 */
export function resolvedGloveObbContactsBoxingTarget(target, pose, songTimeMs, timingWindowMs, volume = {}) {
  if (volume.scale === 0) return false;
  return boxingContactAtEligibleTime(target, pose, songTimeMs, timingWindowMs, volume, null);
}

/** Play's later visibility deadline extends only eligibility, never glove depth. */
function boxingContactAtEligibleTime(target, pose, songTimeMs, timingWindowMs, volume, afterWindowMs) {
  if (songTimeMs < target.centerTimestampMs - timingWindowMs || songTimeMs > (afterWindowMs ?? target.centerTimestampMs + timingWindowMs)) return false;
  const parts = cachedGloveParts(pose, volume);
  const z = (songTimeMs - target.centerTimestampMs) * 0.006;
  if (!Number.isFinite(z)) throw new TypeError("boxing_target_geometry_nonfinite");
  for (let index = 0; index < parts.length; index += 1) if (cylinderContactsNoteRectangle(parts[index], target, z)) return true;
  return false;
}

/**
 * Intersect a flat-capped cylinder with the note's zero-thickness XY rectangle
 * at song Z. Its exact solid test separates the axial cap interval from the
 * perpendicular radius, so an axis-distance capsule cannot extend the caps.
 * The clipped axis projection, authored rectangle corners and edges supply
 * witnesses even when the cylinder is pitched or rolls in the note plane.
 * @param {import("@aerobeat/web-contracts").AeroEquipmentColliderPart} cylinder
 * @param {Readonly<{x:number,y:number}>} target
 * @param {number} z
 */
function cylinderContactsNoteRectangle(cylinder, target, z) {
  const dx = cylinder.end.x - cylinder.start.x;
  const dy = cylinder.end.y - cylinder.start.y;
  const dz = cylinder.end.z - cylinder.start.z;
  const length = vectorLength3(dx, dy, dz);
  const radius = cylinder.radius;
  // VR Boxing widens the target by the glove's reach (target.halfSize); webcam keeps 0.5.
  const half = typeof target.halfSize === "number" && Number.isFinite(target.halfSize) && target.halfSize > 0 ? target.halfSize : 0.5;
  // VR Boxing targets have depth (target.halfDepth): a solid box around the note's moving Z, so a
  // hook or uppercut that crosses the lane a little short of the hit plane still meets it on time.
  // The webcam note stays a zero-thickness rectangle.
  const halfDepth = typeof target.halfDepth === "number" && Number.isFinite(target.halfDepth) && target.halfDepth > 0 ? target.halfDepth : 0;
  if (halfDepth > 0) {
    const low = z - halfDepth, high = z + halfDepth;
    if (high < Math.min(cylinder.start.z, cylinder.end.z) - cylinder.radius || low > Math.max(cylinder.start.z, cylinder.end.z) + cylinder.radius) return false;
    // Every plane below repeats this XY reject, so test it once before building them.
    const rx = typeof target.halfX === "number" && target.halfX > 0 ? target.halfX : half, ry = typeof target.halfY === "number" && target.halfY > 0 ? target.halfY : half;
    if (target.x + rx < Math.min(cylinder.start.x, cylinder.end.x) - radius || target.x - rx > Math.max(cylinder.start.x, cylinder.end.x) + radius ||
      target.y + ry < Math.min(cylinder.start.y, cylinder.end.y) - radius || target.y - ry > Math.max(cylinder.start.y, cylinder.end.y) + radius) return false;
    // Bounded sampling of the slab (9 planes plus the cylinder's own cap depths), like the swept sampler.
    // Every plane shares the cylinder's length and the face, so they are worked out once (aerobeat-web-assembly-66iaw).
    const startPlane = Math.max(low, Math.min(high, cylinder.start.z)), endPlane = Math.max(low, Math.min(high, cylinder.end.z));
    if (cylinderContactsFace(cylinder, target.x, target.y, rx, ry, length, z)) return true;
    if (startPlane !== z && cylinderContactsFace(cylinder, target.x, target.y, rx, ry, length, startPlane)) return true;
    if (endPlane !== z && endPlane !== startPlane && cylinderContactsFace(cylinder, target.x, target.y, rx, ry, length, endPlane)) return true;
    for (let step = 0; step <= 8; step += 1) {
      const plane = low + (high - low) * step / 8;
      if (plane !== z && plane !== startPlane && plane !== endPlane && cylinderContactsFace(cylinder, target.x, target.y, rx, ry, length, plane)) return true;
    }
    return false;
  }
  // VR Flow notes use a wider-than-tall face (target.halfX/halfY); otherwise a square of `half`.
  const halfX = typeof target.halfX === "number" && target.halfX > 0 ? target.halfX : half;
  const halfY = typeof target.halfY === "number" && target.halfY > 0 ? target.halfY : half;
  return cylinderContactsFace(cylinder, target.x, target.y, halfX, halfY, length, z);
}

/** The zero-thickness face test of cylinderContactsNoteRectangle at plane z.
 * @param {import("@aerobeat/web-contracts").AeroEquipmentColliderPart} cylinder
 * @param {number} x @param {number} y Face centre. @param {number} halfX @param {number} halfY
 * @param {number} length Cap-to-cap length of the cylinder. @param {number} z */
function cylinderContactsFace(cylinder, x, y, halfX, halfY, length, z) {
  const radius = cylinder.radius;
  const minX = x - halfX; const maxX = x + halfX;
  const minY = y - halfY; const maxY = y + halfY;
  if (!(Number.isFinite(minX) && Number.isFinite(maxX) && Number.isFinite(minY) && Number.isFinite(maxY) && Number.isFinite(z) && Number.isFinite(length) && Number.isFinite(radius) && Number.isFinite(radius * radius))) throw new TypeError("boxing_target_geometry_nonfinite");
  // Exact-safe quick reject: the solid flat-capped cylinder lies inside its end points' bounding
  // box grown by the radius; no overlap with the note rectangle (at plane z) means no contact.
  if (z < Math.min(cylinder.start.z, cylinder.end.z) - radius || z > Math.max(cylinder.start.z, cylinder.end.z) + radius ||
    maxX < Math.min(cylinder.start.x, cylinder.end.x) - radius || minX > Math.max(cylinder.start.x, cylinder.end.x) + radius ||
    maxY < Math.min(cylinder.start.y, cylinder.end.y) - radius || minY > Math.max(cylinder.start.y, cylinder.end.y) + radius) return false;
  // For a convex cylinder, intersection with a rectangle in one plane is
  // witnessed by its nearest XY point to the axis at a permitted axial range,
  // or by the target edge/corner where a cap/rim first enters the rectangle.
  if (pointInCylinder(cylinder, length, z, Math.max(minX, Math.min(maxX, cylinder.start.x)), Math.max(minY, Math.min(maxY, cylinder.start.y))) || pointInCylinder(cylinder, length, z, Math.max(minX, Math.min(maxX, cylinder.end.x)), Math.max(minY, Math.min(maxY, cylinder.end.y)))) return true;
  // With a tilted axis, the plane's closest point on the axis is a separate
  // interior witness: both projected endpoints can lie beyond opposite edges.
  const dz = cylinder.end.z - cylinder.start.z;
  if (dz !== 0) {
    const dx = cylinder.end.x - cylinder.start.x, dy = cylinder.end.y - cylinder.start.y;
    const crossing = (z - cylinder.start.z) / dz;
    if (crossing >= 0 && crossing <= 1 && pointInCylinder(cylinder, length, z, Math.max(minX, Math.min(maxX, cylinder.start.x + dx * crossing)), Math.max(minY, Math.min(maxY, cylinder.start.y + dy * crossing)))) return true;
  }
  if (pointInCylinder(cylinder, length, z, minX, minY) || pointInCylinder(cylinder, length, z, minX, maxY) || pointInCylinder(cylinder, length, z, maxX, minY) || pointInCylinder(cylinder, length, z, maxX, maxY)) return true;
  return cylinderCrossesEdge(cylinder, length, z, minX, minY, maxY, true) || cylinderCrossesEdge(cylinder, length, z, maxX, minY, maxY, true) || cylinderCrossesEdge(cylinder, length, z, minY, minX, maxX, false) || cylinderCrossesEdge(cylinder, length, z, maxY, minX, maxX, false);
}

/** Exact solid test of one XY point at song Z: the point relative to the back cap has its axial
 * coordinate bounded by the caps and its perpendicular distance within the radius.
 * @param {import("@aerobeat/web-contracts").AeroEquipmentColliderPart} cylinder @param {number} length @param {number} z @param {number} x @param {number} y */
function pointInCylinder(cylinder, length, z, x, y) {
  const start = cylinder.start, axis = cylinder.axis, radius = cylinder.radius;
  const vx = x - start.x; const vy = y - start.y; const vz = z - start.z;
  const axial = vx * axis.x + vy * axis.y + vz * axis.z;
  const radialSquared = vx * vx + vy * vy + vz * vz - axial * axial;
  if (!(Number.isFinite(vx) && Number.isFinite(vy) && Number.isFinite(vz) && Number.isFinite(axial) && Number.isFinite(radialSquared))) throw new TypeError("boxing_target_geometry_nonfinite");
  return axial >= -Number.EPSILON && axial <= length + Number.EPSILON && radialSquared <= radius * radius + Number.EPSILON;
}

/** One rectangle edge (x = fixed when vertical, else y = fixed) against the cylinder: cap crossings,
 * then the exact closest point to the axis. Along the edge the squared radial distance is a convex
 * quadratic, so its minimum inside the caps is a cap crossing, a corner (already tested by the
 * caller) or its stationary point clamped to the edge.
 * @param {import("@aerobeat/web-contracts").AeroEquipmentColliderPart} cylinder @param {number} length @param {number} z
 * @param {number} fixed @param {number} low @param {number} high @param {boolean} vertical */
function cylinderCrossesEdge(cylinder, length, z, fixed, low, high, vertical) {
  const start = cylinder.start, axis = cylinder.axis;
  const slope = vertical ? axis.y : axis.x;
  if (slope !== 0) for (let capIndex = 0; capIndex < 2; capIndex += 1) {
    const cap = capIndex === 0 ? 0 : length;
    const projected = vertical ? (fixed - start.x) * axis.x + (low - start.y) * axis.y + (z - start.z) * axis.z : (low - start.x) * axis.x + (fixed - start.y) * axis.y + (z - start.z) * axis.z;
    const crossing = low + (cap - projected) / slope;
    if (crossing >= low && crossing <= high && (vertical ? pointInCylinder(cylinder, length, z, fixed, crossing) : pointInCylinder(cylinder, length, z, crossing, fixed))) return true;
  }
  // d/du [u^2 - (rest + u * slope)^2] = 0, u measured from the axis start along the edge. The
  // denominator is 1 - slope^2 written without cancellation; zero means the axis is parallel to the
  // edge, where the radial distance is constant and any point of the edge will do.
  const offset = fixed - (vertical ? start.x : start.y), across = vertical ? axis.x : axis.y;
  const rest = offset * across + (z - start.z) * axis.z;
  const denominator = across * across + axis.z * axis.z;
  const origin = vertical ? start.y : start.x;
  const nearest = Math.max(low, Math.min(high, denominator > 0 ? origin + slope * rest / denominator : origin));
  return vertical ? pointInCylinder(cylinder, length, z, fixed, nearest) : pointInCylinder(cylinder, length, z, nearest, fixed);
}

/**
 * Use the shared contracts bounds for timing and the fixed base note cell in
 * Flow; its saber controls only resize the blade, never the target or slab.
 * Boxer scoring uses its own fixed authored target and shared cylinder.
 * @param {"flow"} mode
 * @param {Point2} center
 * @param {Point2} halfSize
 * @param {number} timingWindowMs
 */
function resolveTargetColliderBounds(mode, center, halfSize, timingWindowMs) {
  return resolveColliderBounds({ mode, center: { x: center.x, y: center.y, z: 0 }, halfWidth: halfSize.x, halfHeight: halfSize.y, settings: colliderSettingsDefaults[mode], timingWindowMs, speedWuPerMs: 0.006 });
}

/** @param {Point2} start @param {Point2} end @param {Readonly<{minX:number,maxX:number,minY:number,maxY:number}>} rectangle @param {number} radius */
function segmentContactsRectangle(start, end, rectangle, radius) {
  const { minX, maxX, minY, maxY } = rectangle, sx = start.x, sy = start.y, ex = end.x, ey = end.y;
  if (sx >= minX && sx <= maxX && sy >= minY && sy <= maxY) return true;
  if (ex >= minX && ex <= maxX && ey >= minY && ey <= maxY) return true;
  // Corners in order: (minX,minY), (maxX,minY), (maxX,maxY), (minX,maxY). Plain numbers: this runs for every sampled pose.
  if (segmentsContact(sx, sy, ex, ey, minX, minY, maxX, minY) || segmentsContact(sx, sy, ex, ey, maxX, minY, maxX, maxY) ||
    segmentsContact(sx, sy, ex, ey, maxX, maxY, minX, maxY) || segmentsContact(sx, sy, ex, ey, minX, maxY, minX, minY)) return true;
  const distance = Math.min(pointRectangleDistance(sx, sy, minX, maxX, minY, maxY), pointRectangleDistance(ex, ey, minX, maxX, minY, maxY),
    pointSegmentDistance(minX, minY, sx, sy, ex, ey), pointSegmentDistance(maxX, minY, sx, sy, ex, ey),
    pointSegmentDistance(maxX, maxY, sx, sy, ex, ey), pointSegmentDistance(minX, maxY, sx, sy, ex, ey));
  return distance <= radius + Number.EPSILON;
}

/** @param {number} x @param {number} y @param {number} minX @param {number} maxX @param {number} minY @param {number} maxY */
function pointRectangleDistance(x, y, minX, maxX, minY, maxY) { return vectorLength2(Math.max(minX - x, 0, x - maxX), Math.max(minY - y, 0, y - maxY)); }
/** @param {number} x @param {number} y @param {number} sx @param {number} sy @param {number} ex @param {number} ey */
function pointSegmentDistance(x, y, sx, sy, ex, ey) { const dx = ex - sx; const dy = ey - sy; const lengthSquared = dx * dx + dy * dy; const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((x - sx) * dx + (y - sy) * dy) / lengthSquared)); return vectorLength2(x - (sx + t * dx), y - (sy + t * dy)); }
/** @param {number} px @param {number} py @param {number} qx @param {number} qy @param {number} rx @param {number} ry */
function cross(px, py, qx, qy, rx, ry) { return (qx - px) * (ry - py) - (qy - py) * (rx - px); }
/** @param {number} x @param {number} y @param {number} sx @param {number} sy @param {number} ex @param {number} ey @param {number} epsilon */
function onSegment(x, y, sx, sy, ex, ey, epsilon) { return x >= Math.min(sx, ex) - epsilon && x <= Math.max(sx, ex) + epsilon && y >= Math.min(sy, ey) - epsilon && y <= Math.max(sy, ey) + epsilon; }
/** Segment a-b against segment c-d. @param {number} ax @param {number} ay @param {number} bx @param {number} by @param {number} cx @param {number} cy @param {number} dx @param {number} dy */
function segmentsContact(ax, ay, bx, by, cx, cy, dx, dy) {
  const epsilon = 1e-12;
  const abC = cross(ax, ay, bx, by, cx, cy); const abD = cross(ax, ay, bx, by, dx, dy); const cdA = cross(cx, cy, dx, dy, ax, ay); const cdB = cross(cx, cy, dx, dy, bx, by);
  if (Math.abs(abC) <= epsilon && onSegment(cx, cy, ax, ay, bx, by, epsilon)) return true;
  if (Math.abs(abD) <= epsilon && onSegment(dx, dy, ax, ay, bx, by, epsilon)) return true;
  if (Math.abs(cdA) <= epsilon && onSegment(ax, ay, cx, cy, dx, dy, epsilon)) return true;
  if (Math.abs(cdB) <= epsilon && onSegment(bx, by, cx, cy, dx, dy, epsilon)) return true;
  return ((abC > epsilon && abD < -epsilon) || (abC < -epsilon && abD > epsilon)) && ((cdA > epsilon && cdB < -epsilon) || (cdA < -epsilon && cdB > epsilon));
}

/* ------------------------------------------------------------------------
 * Swept (time-based) hit test
 *
 * A hit is no longer a single snapshot in time: the equipment is swept
 * through every song-time inside the beat's timing window
 * `[center - window, afterWindowMs ?? center + window]` and the
 * beat's XY cell box is tested at each sampled and interpolated pose. The
 * Flow note timing is independent of reach: a beat's Z is
 * `(t - center) * 0.006` inside the base timing slab.
 * Because the test integrates over the whole window, a late hit that the
 * old single-snapshot test tunnels through (sparse low-FPS samples that jump
 * from before the window to after it) is caught by the interpolation across
 * the gap. Results are deterministic in the pose history alone: identical
 * histories produce identical hits at any camera update rate.
 * ------------------------------------------------------------------------ */

/**
 * Frame-rate-independent margin kept beyond the deepest possible window
 * (300 ms max window × 4 max depth factor) so a bounded pose history always
 * covers recent swept ranges. A retained predecessor brackets sparse gaps;
 * unbounded depth settings do not imply unlimited retained history.
 */
export const sweptPoseHistoryMarginMs = 200;

/** Returns the given object, so EntryPoses can add its private field to it. */
const SameObject = /** @type {new (value: object) => object} */ (/** @type {unknown} */ (function (/** @type {object} */ value) { return value; }));
/** The interpolated poses after a history entry, kept privately on the entry instead of in a weak map: the browser
 * checks every weak map entry during its long memory collections (aerobeat-web-assembly-66iaw). */
class EntryPoses extends SameObject {
  /** @type {ResolvedAfter | undefined} */
  #poses = undefined;
  /** @param {object} entry @returns {ResolvedAfter | undefined} */
  static get(entry) { return #poses in entry ? entry.#poses : resolvedPoseCache.get(entry); }
  /** What notes remember about the segment that starts at this entry. It goes when the entry is trimmed. @type {Map<object, object> | undefined} */
  #segments = undefined;
  /** @param {object} entry @returns {Map<object, object> | undefined} */
  static segments(entry) { return #segments in entry ? entry.#segments : segmentsElsewhere.get(entry); }
  /** @param {object} entry @param {Map<object, object>} segments */
  static setSegments(entry, segments) { if (#segments in entry) entry.#segments = segments; else segmentsElsewhere.set(entry, segments); }
  /** @param {object} entry */
  static release(entry) { if (#poses in entry) entry.#poses = undefined; }
  /** @param {object} entry @param {ResolvedAfter} poses */
  static set(entry, poses) { if (#poses in entry) entry.#poses = poses; else resolvedPoseCache.set(entry, poses); }
}
/** What is known about one history array, kept privately on it (see EntryPoses). Histories made elsewhere use the weak maps. */
class HistoryFacts extends SameObject {
  /** @type {object | undefined} */
  #line = undefined;
  /** @type {boolean | undefined} */
  #ascending = undefined;
  /** @param {object} history @returns {object | undefined} */
  static line(history) { return #line in history ? history.#line : historyLines.get(history); }
  /** @param {object} history @param {object} line */
  static setLine(history, line) { if (#line in history) history.#line = line; else historyLines.set(history, line); }
  /** @param {object} history @returns {boolean | undefined} */
  static ascending(history) { return #ascending in history ? history.#ascending : ascendingHistories.get(history); }
  /** @param {object} history @param {boolean} ascending */
  static setAscending(history, ascending) { if (#ascending in history) history.#ascending = ascending; else ascendingHistories.set(history, ascending); }
}
/** @template {object} T @param {T} history @returns {Readonly<T>} */
function keptHistory(history) { new HistoryFacts(history); return Object.freeze(history); }
/** How many entries back the interpolated poses are let go. Nearly every later read is newer than this; the few
 * older ones (a note touched from the wrong direction) are worked out again once and then kept. Kept for the whole
 * history, they outlived the short collections and brought on the long ones (aerobeat-web-assembly-66iaw). */
const interpolatedPoseEntries = 8;
/** @param {number} t @param {ResolvedPose} pose @returns {Readonly<{t:number, pose: ResolvedPose}>} */
function historyEntry(t, pose) { const entry = { t, pose }; new EntryPoses(entry); return Object.freeze(entry); }

/**
 * Retain a bounded, ascending per-role resolved-pose history.
 *
 * Entries are stamped with the song position the pose was MEASURED at, not the
 * playhead that happened to consume it. A slow pipeline therefore delays when a
 * pose enters the history instead of shifting it forward on the timeline, so
 * the swept judge keeps testing the swing against the beats it actually passed.
 * A timestamp that is already present replaces its pose (idempotent republish),
 * and an out-of-order entry is inserted in its correct place rather than
 * discarding the neighbours.
 *
 * @param {ReadonlyArray<Readonly<{t:number, pose: ResolvedPose}>>} history
 * @param {ResolvedPose | null} pose
 * @param {number} timestampMs The measurement song time for this entry.
 * @param {number} trimMs Total trim window (deepest legal window + margin).
 * @returns {ReadonlyArray<Readonly<{t:number, pose: ResolvedPose}>>}
 */
export function pushPoseHistory(history, pose, timestampMs, trimMs) {
  if (pose === null) return Object.freeze([]);
  if (!Number.isFinite(timestampMs)) return history;
  // Almost every frame only appends a newer pose: same result as the general path below, copied once without iterators.
  if (history.length > 0 && isAscendingHistory(history) && history[history.length - 1].t < timestampMs) {
    const cutoff = timestampMs - trimMs;
    let firstInside = 0;
    while (firstInside < history.length && !(history[firstInside].t > cutoff)) firstInside += 1;
    if (firstInside === history.length && !(timestampMs > cutoff)) firstInside += 1;
    const start = Math.max(0, firstInside - 1), next = new Array(history.length - start + 1);
    for (let index = start; index < history.length; index += 1) next[index - start] = history[index];
    next[next.length - 1] = historyEntry(timestampMs, pose);
    keptHistory(next);
    HistoryFacts.setLine(next, historyLine(history)); HistoryFacts.setAscending(next, true);
    if (next.length > interpolatedPoseEntries) EntryPoses.release(next[next.length - 1 - interpolatedPoseEntries]);
    return next;
  }
  const entry = () => historyEntry(timestampMs, pose);
  const kept = [];
  let inserted = false;
  for (const candidate of history) {
    if (candidate.t === timestampMs) { kept.push(entry()); inserted = true; continue; }
    if (!inserted && candidate.t > timestampMs) { kept.push(entry()); inserted = true; }
    kept.push(candidate);
  }
  if (!inserted) kept.push(entry());
  const cutoff = kept[kept.length - 1].t - trimMs;
  // Keep one predecessor at/before the cutoff to bracket sparse segments.
  // Null/reset boundaries still clear the entire history, including this point.
  const firstInside = kept.findIndex((candidate) => candidate.t > cutoff);
  return keptHistory(kept.slice(Math.max(0, (firstInside < 0 ? kept.length : firstInside) - 1)));
}

/** Histories that only grew by appending (and trimming the front) share one line: their common entries are the same. @type {WeakMap<object, object>} */
const historyLines = new WeakMap();
/** @param {object} history @returns {object} */
function historyLine(history) { let line = HistoryFacts.line(history); if (!line) { line = {}; HistoryFacts.setLine(history, line); } return line; }

/** @param {Readonly<{minX:number,maxX:number,minY:number,maxY:number}>} rectangle @param {number} radius */
function circleContactsRectangle(center, rectangle, radius) {
  const nearestX = Math.max(rectangle.minX, Math.min(center.x, rectangle.maxX));
  const nearestY = Math.max(rectangle.minY, Math.min(center.y, rectangle.maxY));
  return vectorLength2(center.x - nearestX, center.y - nearestY) <= radius + Number.EPSILON;
}

/**
 * Interpolate two resolved poses at a normalized progress in [0, 1].
 * Anchors interpolate linearly, orientation via shortest-path slerp, scale
 * linearly; identity fields carry from the start pose.
 *
 * @param {ResolvedPose} start
 * @param {ResolvedPose} target
 * @param {number} progress
 * @returns {ResolvedPose}
 */
export function lerpResolvedEquipmentPose(start, target, progress) {
  const p = Math.max(0, Math.min(1, progress));
  return createResolvedEquipmentPose({
    role: start.role,
    mode: start.mode,
    anchor: {
      x: start.anchor.x + (target.anchor.x - start.anchor.x) * p,
      y: start.anchor.y + (target.anchor.y - start.anchor.y) * p,
      z: start.anchor.z + (target.anchor.z - start.anchor.z) * p
    },
    scale: start.scale + (target.scale - start.scale) * p,
    orientation: slerpEquipmentQuaternionShortest(start.orientation, target.orientation, p),
    geometryIdentity: start.geometryIdentity,
    configIdentity: start.configIdentity
  });
}

/** @param {Readonly<{centerX:number,centerY:number,halfX:number,halfY:number}>} box @param {unknown} pose @param {{scale?:number,depthForward?:number,depthBackward?:number,depthBackwardAthleteFacing?:boolean}} volume @param {number} timingWindowMs */
/** @typedef {{scale?:number,depthForward?:number,depthBackward?:number,depthBackwardAthleteFacing?:boolean}} PartsVolume */
/** One frozen pose's collider parts for one volume, then those of its other volumes (one or two in a run).
 * @template Parts @typedef {{scale:unknown,depthForward:unknown,depthBackward:unknown,hasFacing:boolean,facing:unknown,parts:Parts,next:any}} CachedParts */
/** The swept judge re-tests the same poses for every note in the window. @type {WeakMap<object, CachedParts<ReturnType<typeof resolveSaberColliderParts>>>} */
const saberPartsCache = new WeakMap();
/** @type {WeakMap<object, CachedParts<ReturnType<typeof resolveGloveColliderParts>>>} */
const glovePartsCache = new WeakMap();
/** @param {unknown} pose @param {PartsVolume} volume */
function cachedSaberParts(pose, volume) { return cachedParts(saberPartsCache, resolveSaberColliderParts, pose, volume); }
/** @param {unknown} pose @param {PartsVolume} volume */
function cachedGloveParts(pose, volume) { return cachedParts(glovePartsCache, resolveGloveColliderParts, pose, volume); }
/** @template Parts @param {WeakMap<object, CachedParts<Parts>>} cache @param {(pose:unknown, volume:PartsVolume) => Parts} resolve @param {unknown} pose @param {PartsVolume} volume @returns {Parts} */
function cachedParts(cache, resolve, pose, volume) {
  const object = typeof pose === "object" && pose !== null;
  // A pose has one mode, so it only ever holds saber parts or glove parts; the cache is for poses built elsewhere.
  const first = object ? /** @type {CachedParts<Parts> | undefined} */ (equipmentPoseDerived(pose)) ?? cache.get(pose) : undefined;
  const hasFacing = Object.hasOwn(volume, "depthBackwardAthleteFacing");
  for (let entry = first; entry; entry = entry.next) if (entry.scale === volume.scale && entry.depthForward === volume.depthForward && entry.depthBackward === volume.depthBackward && entry.hasFacing === hasFacing && entry.facing === volume.depthBackwardAthleteFacing) return entry.parts;
  const parts = resolve(pose, volume);
  const entry = { scale: volume.scale, depthForward: volume.depthForward, depthBackward: volume.depthBackward, hasFacing, facing: volume.depthBackwardAthleteFacing, parts, next: first };
  // Only frozen poses are stored.
  if (object && Object.isFrozen(pose) && !keepEquipmentPoseDerived(pose, entry)) cache.set(pose, entry);
  return parts;
}
/** One note's remembered segments for one window. The facts are stored on the history entries, never here: a note lives
 * for the whole song and would keep trimmed history alive (aerobeat-web-assembly-4fd2b). */
class SegmentMemo {
  /** @param {object} entry @returns {object | undefined} */
  get(entry) { return EntryPoses.segments(entry)?.get(this); }
  /** @param {object} entry @param {object} value */
  set(entry, value) { let segments = EntryPoses.segments(entry); if (!segments) { segments = new Map(); EntryPoses.setSegments(entry, segments); } segments.set(this, value); }
}
/** Segments of entries not made by pushPoseHistory. @type {WeakMap<object, Map<object, object>>} */
const segmentsElsewhere = new WeakMap();
/** Everything the judge remembers about one note, in plain fields: one weak entry per note instead of several weak maps each.
 * @typedef {{segments:Map<string, SegmentMemo>,lastFlow:NoteMemo|undefined,lastBoxing:NoteMemo|undefined,near:NearScan|undefined}} NoteRecord */
/** @type {WeakMap<object, NoteRecord>} */
const noteRecords = new WeakMap();
/** @param {object} event @returns {NoteRecord} */
function noteRecord(event) { let record = noteRecords.get(event); if (!record) { record = { segments: new Map(), lastFlow: undefined, lastBoxing: undefined, near: undefined }; noteRecords.set(event, record); } return record; }
/** Per window: history segments (start entry -> end entry) whose samples never touched the note. @param {NoteRecord} record @param {string} key @returns {SegmentMemo} */
function contactFreeSegments(record, key) { let segments = record.segments.get(key); if (!segments) { segments = new SegmentMemo(); record.segments.set(key, segments); } return segments; }
/** Last memo inputs per note: equal inputs always build the same key, so no key is built.
 * @typedef {{center:number,start:number,end:number,timingWindowMs:number,scale:unknown,depthForward:unknown,depthBackward:unknown,hasFacing:boolean,facing:unknown,solid3d:unknown,x:unknown,y:unknown,halfSize:unknown,halfDepth:unknown,qualified:unknown,segments:SegmentMemo}} NoteMemo */
/** @param {NoteMemo | undefined} last @param {number} center @param {number} start @param {number} end @param {number} timingWindowMs @param {PartsVolume} volume */
function sameMemoWindow(last, center, start, end, timingWindowMs, volume) {
  return last !== undefined && last.center === center && last.start === start && last.end === end && last.timingWindowMs === timingWindowMs && last.scale === volume.scale && last.depthForward === volume.depthForward && last.depthBackward === volume.depthBackward && last.facing === volume.depthBackwardAthleteFacing && last.hasFacing === Object.hasOwn(volume, "depthBackwardAthleteFacing");
}
/** @param {object} event @param {number} center @param {number} start @param {number} end @param {number} timingWindowMs @param {PartsVolume} volume @param {boolean | "webcam"} solid3d */
function flowContactFreeSegments(event, center, start, end, timingWindowMs, volume, solid3d) {
  const record = noteRecord(event), last = record.lastFlow;
  if (sameMemoWindow(last, center, start, end, timingWindowMs, volume) && last?.solid3d === solid3d) return last.segments;
  const segments = contactFreeSegments(record, `flow|${center}|${start}|${end}|${volumeKey(volume)}|${solid3d}|${timingWindowMs}`);
  record.lastFlow = { center, start, end, timingWindowMs, scale: volume.scale, depthForward: volume.depthForward, depthBackward: volume.depthBackward, hasFacing: Object.hasOwn(volume, "depthBackwardAthleteFacing"), facing: volume.depthBackwardAthleteFacing, solid3d, x: 0, y: 0, halfSize: 0, halfDepth: 0, qualified: false, segments };
  return segments;
}
/** @param {object} event @param {{x:number,y:number,halfSize?:number,halfDepth?:number}} target @param {boolean} qualified @param {number} center @param {number} start @param {number} end @param {number} timingWindowMs @param {PartsVolume} volume */
function boxingContactFreeSegments(event, target, qualified, center, start, end, timingWindowMs, volume) {
  const record = noteRecord(event), last = record.lastBoxing;
  if (sameMemoWindow(last, center, start, end, timingWindowMs, volume) && last?.qualified === qualified && last.x === target.x && last.y === target.y && last.halfSize === target.halfSize && last.halfDepth === target.halfDepth) return last.segments;
  const segments = contactFreeSegments(record, `boxing|${center}|${target.x}|${target.y}|${target.halfSize}|${target.halfDepth}|${qualified}|${start}|${end}|${timingWindowMs}|${volumeKey(volume)}`);
  record.lastBoxing = { center, start, end, timingWindowMs, scale: volume.scale, depthForward: volume.depthForward, depthBackward: volume.depthBackward, hasFacing: Object.hasOwn(volume, "depthBackwardAthleteFacing"), facing: volume.depthBackwardAthleteFacing, solid3d: true, x: target.x, y: target.y, halfSize: target.halfSize, halfDepth: target.halfDepth, qualified, segments };
  return segments;
}
/** Note collider bounds per cell box and timing window. @type {Map<string, ReturnType<typeof resolveTargetColliderBounds>>} */
const flowBoundsCache = new Map();
/**
 * VR Flow note hit box, in cells (one cell = one 0.6 m lane). It matches Beat Saber's arrow-note
 * "good cut" box, 0.8 m wide x 0.5 m tall x 1.0 m deep with its centre 0.25 m toward the player
 * (aerobeat-web-assembly-5ovqk; zguc4 first gave the note depth). Derrick cuts a median 0.34 m
 * nearer his body than the note plane; the reach toward the athlete covers that.
 */
/** VR Flow notes can be cut this early (ms before centre) when the timing window is shorter: Derrick cuts a median 125 ms early and missed many at 195-250 ms (5ovqk, Beat Saber lets notes be cut early). */
export const xrFlowEarlyWindowMs = 250;
export const xrFlowNoteHitBox = Object.freeze({ halfX: 0.4 / 0.6, halfY: 0.25 / 0.6, halfDepth: 0.5 / 0.6, towardAthlete: 0.25 / 0.6 });
/**
 * Webcam Flow note hit box, in cells. Webcam has no real depth (the blade lies on the hit plane), so
 * the note's depth is its timing window: notes move 0.006 cells/ms, and the box reaches the blade
 * from the window start (180 ms early by default) until the note's late allowance (Play keeps a
 * visible note hittable up to 1 s late). It keeps the 1 x 1 cell face (Derrick, Dec 24: one collider
 * system for VR and webcam).
 * @param {number} timingWindowMs @param {number} lateMs How long after the beat the note stays hittable.
 */
export function webcamFlowNoteHitBox(timingWindowMs, lateMs = timingWindowMs) {
  const early = timingWindowMs * 0.006, late = lateMs * 0.006;
  return Object.freeze({ halfX: 0.5, halfY: 0.5, halfDepth: (early + late) / 2, towardAthlete: (early - late) / 2 });
}
/** @param {Readonly<{centerX:number,centerY:number,halfX:number,halfY:number}>} box @param {Readonly<{x:number,y:number,halfX:number,halfY:number,halfDepth:number,towardAthlete:number}> | null} target The note box with depth (VR, and webcam's timing-depth box); null for the flat test. @param {unknown} pose @param {{scale?:number,depthForward?:number,depthBackward?:number,depthBackwardAthleteFacing?:boolean}} volume @param {number} timingWindowMs @param {number} offsetMs Sample time minus note center (VR only). */
function flowSweptContactAtPose(box, target, pose, volume, timingWindowMs, offsetMs) {
  const parts = cachedSaberParts(pose, volume);
  if (volume.scale === 0) return false;
  // VR rules: the real 3D blade against the note rectangle at its moving Z
  // (Beat Saber style). Webcam scoring keeps the flattened XY test below.
  if (target !== null) {
    // Judge z grows toward the athlete (z = (hitPlane - forward) / cell), so the box centre moves +z.
    const z = offsetMs * 0.006 + target.towardAthlete;
    if (target.webcam) return parts.some((part) => bladeContactsDepthBox(part, target, z));
    for (let index = 0; index < parts.length; index += 1) if (cylinderContactsNoteRectangle(parts[index], target, z)) return true;
    return false;
  }
  const boundsKey = `${box.centerX}|${box.centerY}|${box.halfX}|${box.halfY}|${timingWindowMs}`;
  let bounds = flowBoundsCache.get(boundsKey);
  if (!bounds) { if (flowBoundsCache.size > 256) flowBoundsCache.clear(); bounds = resolveTargetColliderBounds("flow", { x: box.centerX, y: box.centerY }, { x: box.halfX, y: box.halfY }, timingWindowMs); flowBoundsCache.set(boundsKey, bounds); }
  return parts.some((capsule) => segmentContactsRectangle(capsule.start, capsule.end, bounds, capsule.radius));
}

/**
 * Exact webcam test: clip the blade axis to the note box's depth range (widened by the blade radius),
 * then test what is left against the note face in XY. Webcam blades lie almost flat, so the slab
 * sampling used for VR would miss a slightly tilted blade between its planes.
 * @param {import("@aerobeat/web-contracts").AeroEquipmentColliderPart} part
 * @param {Readonly<{x:number,y:number,halfX:number,halfY:number,halfDepth:number}>} target @param {number} z Box centre depth.
 */
function bladeContactsDepthBox(part, target, z) {
  const low = z - target.halfDepth - part.radius, high = z + target.halfDepth + part.radius;
  const dz = part.end.z - part.start.z;
  let from = 0, to = 1;
  if (Math.abs(dz) < 1e-12) { if (part.start.z < low || part.start.z > high) return false; }
  else { const a = (low - part.start.z) / dz, b = (high - part.start.z) / dz; from = Math.max(0, Math.min(a, b)); to = Math.min(1, Math.max(a, b)); if (from > to) return false; }
  const at = (u) => ({ x: part.start.x + (part.end.x - part.start.x) * u, y: part.start.y + (part.end.y - part.start.y) * u });
  return segmentContactsRectangle(at(from), at(to), { minX: target.x - target.halfX, maxX: target.x + target.halfX, minY: target.y - target.halfY, maxY: target.y + target.halfY }, part.radius);
}

/**
 * Swept hit test for one beat against a bounded ascending resolved-pose
 * history (`{t, pose}` entries, measurement timestamps in ms).
 *
 * Samples the equipment at every stored pose inside the beat's timing
 * window AND reconstructs bounded spline anchors with optional equipment
 * reprojection between consecutive stored poses, so sparse histories catch a
 * crossing that the old single-snapshot test tunnels through. Returns the
 * EARLIEST qualifying contact time and its diagnostic temporal half — `front` for
 * `t < center`, `back` for `t >= center` — or `null` when never contacted.
 * Flow scores either real contact as Great; Boxing grading is independent.
 *
 * @param {DataRecord} event
 * @param {ReadonlyArray<Readonly<{t:number, pose: ResolvedPose}>>} history
 * @param {number} timingWindowMs
 * @param {{scale?:number,depthForward?:number,depthBackward?:number,depthBackwardAthleteFacing?:boolean}} volume
 * @param {number | null} [afterWindowMs] Play note deadline; null uses the base window.
 * @param {ReprojectEquipmentPose} [reprojectEquipmentPose]
 * @param {(contactMs:number) => boolean} [qualifiesHit] Optional pure time predicate for direction. Initially called only at real contacts; after the first rejected contact, called BEFORE geometry at later samples, including noncontacts. False then skips pose reconstruction/projection. Rejected real contacts still suppress near fallback. Omitted preserves geometry-only selection.
 * @param {(contactMs:number) => void} [onRejectedContact] Observation only: called for a real geometric contact rejected by qualifiesHit, never for qualifier-only prechecks.
 * @param {boolean | "webcam"} [solid3d] true: VR rules, the real 3D blade against the Beat Saber note box at its moving Z. "webcam": the webcam note box whose depth is its timing window (webcamFlowNoteHitBox). false: the legacy flat test.
 */
export function sweptSaberContactsFlowTarget(event, history, timingWindowMs, volume = {}, afterWindowMs = null, reprojectEquipmentPose, qualifiesHit, onRejectedContact, solid3d = false) {
  if (history.length === 0) return null;
  const center = Number(event.centerTimestampMs);
  // A history outside both the hit window and the near sub-window yields no sample time (exact early exit).
  const earlyMs = solid3d === true ? Math.max(timingWindowMs, xrFlowEarlyWindowMs) : timingWindowMs;
  if (sweptFlowWindowMissesHistory(history, center, timingWindowMs, afterWindowMs, earlyMs)) return null;
  const box = flowNoteCellBox(event, solid3d === true ? xrFlowRowY : undefined);
  const windowStart = center - earlyMs;
  const windowEnd = afterWindowMs ?? center + timingWindowMs;
  let hadContact = false;
  // Without a reprojector (VR) each frozen history segment is pure geometry for this note, so a
  // segment whose samples never touched the note is skipped on later frames (exact: only
  // contact-free segments are remembered; the newest segment is always tested).
  const memo = !reprojectEquipmentPose && Object.isFrozen(history) && isAscendingHistory(history) ? flowContactFreeSegments(event, center, windowStart, windowEnd, timingWindowMs, volume, solid3d) : null;
  // Sample times ascend, so a segment is finished when a sample of a later one arrives.
  let segmentIndex = -1, segmentTouched = false;
  // Samples of remembered contact-free segments are never generated: they can neither contact
  // nor need the direction predicate.
  const times = overlapSampleTimes(history, windowStart, windowEnd, center, memo);
  const noteBox = solid3d === "webcam" ? webcamFlowNoteHitBox(timingWindowMs, windowEnd - center) : solid3d ? xrFlowNoteHitBox : null;
  const target = noteBox ? { x: box.centerX, y: box.centerY, halfX: noteBox.halfX, halfY: noteBox.halfY, halfDepth: noteBox.halfDepth, towardAthlete: noteBox.towardAthlete, webcam: solid3d === "webcam" } : null;
  try {
    for (let sample = 0; sample < times.length; sample += 1) {
      const t = times[sample];
      // Once real geometry suppresses near fallback, direction alone can reject
      // later samples. A direction pass still requires the exact real geometry.
      const qualified = hadContact && qualifiesHit ? qualifiesHit(t) : undefined;
      if (qualified === false) continue;
      let inSegment = false;
      // After XR direction pruning, a partial segment cannot prove absence of
      // contact. A later frame may qualify a sample skipped on this frame.
      if (memo && !(solid3d === true && qualified === true)) {
        const index = segmentBefore(history, t);
        if (index < history.length - 1 && t > history[index].t) {
          if (memo.get(history[index]) === history[index + 1]) continue;
          if (index !== segmentIndex) { rememberContactFree(memo, history, segmentIndex, segmentTouched); segmentIndex = index; segmentTouched = false; }
          inSegment = true;
        }
      }
      const pose = resolvePoseAt(history, t, reprojectEquipmentPose);
      if (!flowSweptContactAtPose(box, target, pose, volume, timingWindowMs, t - center)) continue;
      if (inSegment) segmentTouched = true;
      hadContact = true;
      if (qualified === true || !qualifiesHit || qualifiesHit(t)) return Object.freeze({ firstContactMs: t, hitDepthHalf: /** @type {HitDepthHalf} */ (t < center ? "front" : "back") });
      onRejectedContact?.(t);
    }
  } finally { releaseSampleTimes(times); }
  if (memo) rememberContactFree(memo, history, segmentIndex, segmentTouched);
  // Wrong-way real contact must not be reclassified as a spatial near.
  if (hadContact) return null;
  // No contact: check for a near-miss. The saber must have been within a
  // tight margin of the cell box at some time inside the 1/4-beat sub-window
  // around the beat center. This captures "close but not quite" — the hand
  // was in the correct cell area with good timing but the capsule didn't
  // touch. The independent 0.25-WU near margin forms a band around the
  // scored Scale1 solid blade radius (.024 WU); at large scales actual hits
  // still take priority. Crossing the cell's general area during a sweep does
  // not qualify — only being close to the cell edge at the right time does.
  const quarterWindow = timingWindowMs * 0.25;
  const nearStart = center - quarterWindow;
  const nearEnd = center + quarterWindow;
  const nearMargin = 0.25;
  let firstNearMs = null;
  // An ascending history wholly outside the sub-window yields no sample time (exact early exit).
  if (isAscendingHistory(history) && (history[history.length - 1].t < nearStart || history[0].t > nearEnd)) return null;
  // Without a reprojector (VR) the scan is pure in the note, volume and the history entries
  // around the sub-window: reuse the last answer while those are unchanged.
  const settled = !reprojectEquipmentPose && Object.isFrozen(event) && Object.isFrozen(history) && isAscendingHistory(history) ? settledNearRun(history, nearStart, nearEnd) : null;
  const known = settled === null ? undefined : noteRecords.get(event)?.near;
  if (settled !== null && known !== undefined && sameNearInputs(known, history, settled, nearStart, nearEnd, volume, solid3d)) firstNearMs = known.firstNearMs;
  else {
    const nearTimes = overlapSampleTimes(history, nearStart, nearEnd, center);
    try {
      for (let sample = 0; sample < nearTimes.length; sample += 1) {
        const t = nearTimes[sample];
        const pose = resolvePoseAt(history, t, reprojectEquipmentPose);
        const parts = cachedSaberParts(pose, volume);
        // VR (Derrick, 5ovqk): an Almost is "same cell but collider miss" - the blade passes through
        // the note's own cell (in the grid plane) without touching its hit box. Webcam keeps the margin.
        if (volume.scale !== 0 && parts.some((capsule) => solid3d === true ? saberCrossesCell(capsule, box) : saberNearCell(capsule, box, nearMargin))) { firstNearMs = t; break; }
      }
    } finally { releaseSampleTimes(nearTimes); }
    if (settled !== null) rememberNearScan(event, history, settled, nearStart, nearEnd, volume, solid3d, firstNearMs);
  }
  if (firstNearMs !== null) return Object.freeze({ nearMiss: true, firstNearMs });
  return null;
}

/** Remember a fully tested Flow segment that never touched the note; the newest segment is always tested again. @param {SegmentMemo} memo @param {ReadonlyArray<object>} history @param {number} index @param {boolean} touched */
function rememberContactFree(memo, history, index, touched) { if (index >= 0 && !touched && index < history.length - 2) memo.set(history[index], history[index + 1]); }

/** Last settled near-miss scan per note: its inputs (values only, so trimmed history entries are not
 * retained) and answer.
 * @typedef {{start:number,end:number,scale:unknown,depthForward:unknown,depthBackward:unknown,hasFacing:boolean,facing:unknown,solid3d:boolean|"webcam",times:number[],poses:ResolvedPose[],firstNearMs:number|null}} NearScan */

/**
 * The entries [from, to] that fix every sample of the near sub-window, once that window is settled:
 * `from` is one before the last entry earlier than `start` (the earliest predecessor any sample's
 * spline reads) and `to` is the first entry later than `end`. Null while either does not exist yet
 * (the window still touches the oldest or newest end of the history).
 * @param {ReadonlyArray<Readonly<{t:number}>>} history @param {number} start @param {number} end
 * @returns {{from:number,to:number} | null}
 */
function settledNearRun(history, start, end) {
  const last = history.length - 1;
  if (last < 1 || !(history[last].t > end) || !(history[0].t < start)) return null;
  const from = segmentBefore(history, start) - 1;
  if (from < 0) return null;
  let to = from + 1;
  while (history[to].t <= end) to += 1;
  return { from, to };
}

/** A judged note is never swept again: let go of everything remembered about it. @param {object} event */
export function forgetJudgedNote(event) { noteRecords.delete(event); }

/** @param {NearScan} known @param {ReadonlyArray<Readonly<{t:number, pose: ResolvedPose}>>} history @param {{from:number,to:number}} run @param {number} start @param {number} end @param {{scale?:number,depthForward?:number,depthBackward?:number,depthBackwardAthleteFacing?:boolean}} volume @param {boolean} solid3d */
function sameNearInputs(known, history, run, start, end, volume, solid3d) {
  if (known.start !== start || known.end !== end || known.solid3d !== solid3d || known.scale !== volume.scale || known.depthForward !== volume.depthForward || known.depthBackward !== volume.depthBackward || known.facing !== volume.depthBackwardAthleteFacing || known.hasFacing !== Object.hasOwn(volume, "depthBackwardAthleteFacing")) return false;
  if (known.times.length !== run.to - run.from + 1) return false;
  for (let index = 0; index < known.times.length; index += 1) {
    const entry = history[run.from + index];
    if (entry.t !== known.times[index] || entry.pose !== known.poses[index]) return false;
  }
  return true;
}

/** @param {object} event @param {ReadonlyArray<Readonly<{t:number, pose: ResolvedPose}>>} history @param {{from:number,to:number}} run @param {number} start @param {number} end @param {{scale?:number,depthForward?:number,depthBackward?:number,depthBackwardAthleteFacing?:boolean}} volume @param {boolean} solid3d @param {number | null} firstNearMs */
function rememberNearScan(event, history, run, start, end, volume, solid3d, firstNearMs) {
  const times = [], poses = [];
  for (let index = run.from; index <= run.to; index += 1) {
    // Only immutable poses can be compared by identity.
    if (!Object.isFrozen(history[index].pose)) return;
    times.push(history[index].t); poses.push(history[index].pose);
  }
  noteRecord(event).near = { start, end, scale: volume.scale, depthForward: volume.depthForward, depthBackward: volume.depthBackward, hasFacing: Object.hasOwn(volume, "depthBackwardAthleteFacing"), facing: volume.depthBackwardAthleteFacing, solid3d, times, poses, firstNearMs };
}

/**
 * INTERNAL presentation hint, not judgement or snapshot authority. Call only
 * with the exact successful swept result for this event/history/window; a
 * near-miss, absent result, or non-finite contact time has no slice. The judge
 * tests the reach-adjusted, XY-projected capsule against a cell rectangle
 * inside the independent note-timing slab, NOT a continuous 3D solid collision.
 * Resolve the full 3D pose at the first sampled contact time, then choose the
 * point on its projected blade
 * axis closest to the cell center among axis points within one capsule radius
 * of the rectangle. Ties choose the smaller axis parameter (start before end).
 * This point is a deterministic locus of the projected overlap, not a physical
 * 3D intersection point. Normalize its projection onto the authored arrow axis
 * across the cell's projected extent; right/up increase toward the tip, and
 * diagonal glyphs use both cell dimensions. Directionless orbs use 0.5.
 * Clamp to [0.15, 0.85] to avoid slicing exactly at glyph edges.
 *
 * @param {DataRecord} event
 * @param {ReadonlyArray<Readonly<{t:number, pose: ResolvedPose}>>} history
 * @param {number} timingWindowMs
 * @param {{scale?:number,depthForward?:number,depthBackward?:number,depthBackwardAthleteFacing?:boolean}} volume
 * @param {Readonly<{firstContactMs:number,hitDepthHalf:HitDepthHalf}> | null} contact Exact swept hit (not near-miss).
 * @param {number | null} [afterWindowMs]
 * @param {ReprojectEquipmentPose} [reprojectEquipmentPose]
 * @param {ReadonlyArray<number>} [rowY] VR row heights (xrFlowRowY), as the swept test used.
 * @param {number} [earlyMs] How early the note could be hit (VR: xrFlowEarlyWindowMs).
 * @returns {number | null}
 */
export function internalFlowFirstContactSliceT(event, history, timingWindowMs, volume, contact, afterWindowMs = null, reprojectEquipmentPose, rowY, earlyMs = timingWindowMs) {
  const t = contact?.firstContactMs;
  if (!Number.isFinite(t) || !history.length || contact?.hitDepthHalf !== (t < Number(event.centerTimestampMs) ? "front" : "back")) return null;
  const box = flowNoteCellBox(event, rowY);
  const center = Number(event.centerTimestampMs);
  if (t < center - earlyMs || t > (afterWindowMs ?? center + timingWindowMs)) return null;
  const bounds = resolveTargetColliderBounds("flow", { x: box.centerX, y: box.centerY }, { x: box.halfX, y: box.halfY }, timingWindowMs);
  const capsule = resolveSaberColliderParts(resolvePoseAt(history, t, reprojectEquipmentPose), volume).find((part) => segmentContactsRectangle(part.start, part.end, bounds, part.radius));
  if (volume.scale === 0 || !capsule) return null;
  const start = capsule.start; const end = capsule.end;
  const direction = event.direction == null ? null : authoredDirectionCone(String(event.direction), 0)?.direction;
  if (!direction) return event.direction == null ? 0.5 : null;
  // Distance to an axis point is convex along the segment. Ternary search its
  // minimum, then binary-search the two radius crossings. The candidate nearest
  // the cell center inside that interval is deterministic even for edge grazes.
  const at = (p) => ({ x: start.x + (end.x - start.x) * p, y: start.y + (end.y - start.y) * p });
  const distance = (p) => pointRectangleDistance(start.x + (end.x - start.x) * p, start.y + (end.y - start.y) * p, bounds.minX, bounds.maxX, bounds.minY, bounds.maxY);
  let low = 0; let high = 1;
  for (let i = 0; i < 64; i += 1) { const a = low + (high - low) / 3; const b = high - (high - low) / 3; if (distance(a) <= distance(b)) high = b; else low = a; }
  const minimum = (low + high) / 2;
  if (distance(minimum) > capsule.radius + Number.EPSILON) return null;
  let first = 0; let last = minimum;
  if (distance(first) > capsule.radius + Number.EPSILON) for (let i = 0; i < 64; i += 1) { const mid = (first + last) / 2; if (distance(mid) <= capsule.radius + Number.EPSILON) last = mid; else first = mid; }
  const entry = distance(0) <= capsule.radius + Number.EPSILON ? 0 : last;
  first = minimum; last = 1;
  if (distance(last) > capsule.radius + Number.EPSILON) for (let i = 0; i < 64; i += 1) { const mid = (first + last) / 2; if (distance(mid) <= capsule.radius + Number.EPSILON) first = mid; else last = mid; }
  const exit = distance(1) <= capsule.radius + Number.EPSILON ? 1 : first;
  const dx = end.x - start.x; const dy = end.y - start.y;
  const centerParameter = dx * dx + dy * dy === 0 ? 0 : ((bounds.minX + bounds.maxX) / 2 - start.x) * dx / (dx * dx + dy * dy) + ((bounds.minY + bounds.maxY) / 2 - start.y) * dy / (dx * dx + dy * dy);
  const locus = at(Math.max(entry, Math.min(exit, centerParameter)));
  const halfExtent = (bounds.maxX - bounds.minX) * Math.abs(direction.x) / 2 + (bounds.maxY - bounds.minY) * Math.abs(direction.y) / 2;
  const projection = ((locus.x - box.centerX) * direction.x + (locus.y - box.centerY) * direction.y) / (2 * halfExtent);
  const sliceT = Math.max(0.15, Math.min(0.85, 0.5 + projection));
  return Number.isFinite(sliceT) ? sliceT : null;
}

/** VR Almost: any point of the blade axis lies inside the note's cell in the grid plane (XY). @param {Readonly<{start:{x:number,y:number},end:{x:number,y:number}}>} capsule @param {Readonly<{centerX:number,centerY:number,halfX:number,halfY:number}>} box */
function saberCrossesCell(capsule, box) {
  return segmentContactsRectangle(capsule.start, capsule.end, { minX: box.centerX - box.halfX, maxX: box.centerX + box.halfX, minY: box.centerY - box.halfY, maxY: box.centerY + box.halfY }, 0);
}

/**
 * Check whether the saber is near the cell box in XY: the distance from
 * either capsule endpoint to the cell rectangle is within the given margin.
 * This is the spatial near-miss test — the hand was close to the correct
 * cell but the capsule never fully contacted it.
 *
 * @param {Readonly<{start:{x:number,y:number},end:{x:number,y:number},radius:number}>} capsule
 * @param {Readonly<{centerX:number,centerY:number,halfX:number,halfY:number}>} box
 * @param {number} margin
 * @returns {boolean}
 */
function saberNearCell(capsule, box, margin) {
  const minX = box.centerX - box.halfX;
  const maxX = box.centerX + box.halfX;
  const minY = box.centerY - box.halfY;
  const maxY = box.centerY + box.halfY;
  const rectDist = (px, py) => {
    const dx = Math.max(minX - px, 0, px - maxX);
    const dy = Math.max(minY - py, 0, py - maxY);
    return vectorLength2(dx, dy);
  };
  return rectDist(capsule.start.x, capsule.start.y) <= margin || rectDist(capsule.end.x, capsule.end.y) <= margin;
}

/**
 * Swept hit test for one boxing target against a bounded ascending
 * resolved-pose history. Same semantics as
 * {@link sweptSaberContactsFlowTarget}; the exact rotated 3D glove cylinder
 * is tested against the moving note rectangle at every sampled time.
 *
 * @param {Readonly<{centerTimestampMs:number,x:number,y:number}>} target
 * @param {ReadonlyArray<Readonly<{t:number, pose: ResolvedPose}>>} history
 * @param {number} timingWindowMs
 * @param {{scale?:number,depthForward?:number,depthBackward?:number,depthBackwardAthleteFacing?:boolean}} volume
 * @param {number | null} [afterWindowMs] Play note deadline; null uses the base window.
 * @param {ReprojectEquipmentPose} [reprojectEquipmentPose]
 * @param {object} [memoOwner] Stable per-note identity (the scored event); enables the VR contact-free segment memo.
 * @param {(contactMs: number) => boolean} [qualifiesHit] VR only: a contact counts only where this accepts it
 *   (a real punch at that moment); later contacts in the window are still tried.
 * @param {Readonly<{beforeMs:number,afterMs:number}> | null} [verdictReach] How far around a contact qualifiesHit
 *   reads the pose history. Give it only when the verdict depends on nothing else, so a rejection whose
 *   whole reach is already measured is final and is not worked out again on later frames.
 */
export function sweptGloveObbContactsBoxingTarget(target, history, timingWindowMs, volume = {}, afterWindowMs = null, reprojectEquipmentPose, memoOwner, qualifiesHit, verdictReach = null) {
  if (volume.scale === 0 || history.length === 0) return null;
  const center = Number(target.centerTimestampMs);
  const windowStart = center - timingWindowMs;
  const windowEnd = afterWindowMs ?? center + timingWindowMs;
  // An ascending history entirely outside the window yields no sample time (exact early exit).
  if (isAscendingHistory(history) && (windowEnd < history[0].t || windowStart > history[history.length - 1].t)) return null;
  // VR (no reprojector): a frozen segment's samples are pure geometry for this note, so a segment
  // that never touched it is skipped on later frames while its previous/next entries are unchanged
  // (they fix every interpolated pose inside it). The newest segment is always retested.
  const memo = !reprojectEquipmentPose && memoOwner && Object.isFrozen(history) && isAscendingHistory(history) ? boxingContactFreeSegments(memoOwner, target, Boolean(qualifiesHit), center, windowStart, windowEnd, timingWindowMs, volume) : null;
  // Sample times ascend, so a segment is finished when a sample of a later one arrives.
  let segmentIndex = -1, segmentTouched = false;
  // Samples of remembered segments are never generated.
  const times = overlapSampleTimes(history, windowStart, windowEnd, center, memo, punchFreeSegment);
  try {
    for (let sample = 0; sample < times.length; sample += 1) {
      const t = times[sample];
      let inSegment = false;
      if (memo) {
        const index = segmentBefore(history, t);
        if (index < history.length - 1 && t > history[index].t) {
          if (index !== segmentIndex) { rememberPunchFree(memo, history, segmentIndex, segmentTouched, verdictReach); segmentIndex = index; segmentTouched = false; }
          inSegment = true;
        }
      }
      const pose = resolvePoseAt(history, t, reprojectEquipmentPose);
      if (!boxingContactAtEligibleTime(target, pose, t, timingWindowMs, volume, afterWindowMs)) continue;
      if (qualifiesHit && !qualifiesHit(t)) { if (inSegment) segmentTouched = true; continue; }
      return Object.freeze({ firstContactMs: t, hitDepthHalf: /** @type {HitDepthHalf} */ (t < center ? "front" : "back") });
    }
  } finally { releaseSampleTimes(times); }
  if (memo) rememberPunchFree(memo, history, segmentIndex, segmentTouched, verdictReach);
  return null;
}
/** Remember a fully tested Boxing segment that never touched the note, or whose contacts were all
 * rejected for good (verdictReach); the newest segment is always tested again.
 * Values only: storing the previous entry object would chain every trimmed entry alive (see resolvedPoseCache).
 * @param {SegmentMemo} memo @param {ReadonlyArray<Readonly<{t:number, pose: ResolvedPose}>>} history @param {number} index @param {boolean} touched
 * @param {Readonly<{beforeMs:number,afterMs:number}> | null} verdictReach */
function rememberPunchFree(memo, history, index, touched, verdictReach) {
  if (index < 0 || index >= history.length - 2) return;
  const next = history[index + 1]; const previous = history[index - 1] ?? null;
  if (touched && (verdictReach === null || next.t + verdictReach.afterMs > history[history.length - 1].t)) return;
  memo.set(history[index], Object.freeze({ nextT: next.t, nextPose: next.pose, prevT: previous?.t ?? null, prevPose: previous?.pose ?? null,
    line: touched ? historyLine(history) : null, reachFrom: touched && verdictReach !== null ? history[index].t - verdictReach.beforeMs : 0 }));
}
/** Whether segment `index` is remembered and everything its result read is unchanged. @param {SegmentMemo} memo @param {ReadonlyArray<Readonly<{t:number, pose: ResolvedPose}>>} history @param {number} index */
function punchFreeSegment(memo, history, index) {
  const known = /** @type {{nextT:number,nextPose:ResolvedPose,prevT:number|null,prevPose:ResolvedPose|null,line:object|null,reachFrom:number} | undefined} */ (memo.get(history[index]));
  if (known === undefined) return false;
  const next = history[index + 1]; const previous = history[index - 1] ?? null;
  return known.nextT === next.t && known.nextPose === next.pose && known.prevT === (previous?.t ?? null) && known.prevPose === (previous?.pose ?? null) &&
    // A rejection also read earlier and later entries: same line, and trimming has not reached them.
    (known.line === null || known.line === historyLine(history) && history[1].t <= known.reachFrom);
}
/** @param {SegmentMemo} memo @param {ReadonlyArray<object>} history @param {number} index */
function contactFreeSegment(memo, history, index) { return memo.get(history[index]) === history[index + 1]; }
/** Volume fields that select glove/saber collider geometry (depthBackwardAthleteFacing presence matters). @param {{scale?:number,depthForward?:number,depthBackward?:number,depthBackwardAthleteFacing?:boolean}} volume */
function volumeKey(volume) { return `${volume.scale}|${volume.depthForward}|${volume.depthBackward}|${Object.hasOwn(volume, "depthBackwardAthleteFacing")}|${volume.depthBackwardAthleteFacing}`; }
/** Strictly ascending `t` (pushPoseHistory's invariant); memoized per frozen history. @type {WeakMap<object, boolean>} */
const ascendingHistories = new WeakMap();
/** @param {ReadonlyArray<Readonly<{t:number}>>} history */
function isAscendingHistory(history) {
  // One frame reads the same history thousands of times.
  if (history === lastHistory) return lastHistoryAscending;
  const frozen = Object.isFrozen(history);
  let ascending = frozen ? HistoryFacts.ascending(history) : undefined;
  if (ascending === undefined) {
    ascending = true; for (let index = 1; index < history.length; index += 1) if (!(history[index].t > history[index - 1].t)) { ascending = false; break; }
    if (frozen) HistoryFacts.setAscending(history, ascending);
  }
  if (frozen) { lastHistory = history; lastHistoryAscending = ascending; }
  return ascending;
}
/** Most recent frozen history asked about. @type {ReadonlyArray<object> | null} */
let lastHistory = null;
let lastHistoryAscending = false;
/** Linear form of segmentBefore for histories that are not strictly ascending. @param {ReadonlyArray<Readonly<{t:number}>>} history @param {number} t */
function linearSegmentBefore(history, t) { let index = 0; while (index < history.length - 1 && history[index + 1].t < t) index += 1; return index; }
/** Where a forward walk for the first segment with t <= history[i + 1].t may start: segmentBefore for ascending histories, else 0. @param {ReadonlyArray<Readonly<{t:number}>>} history @param {number} t */
function firstSegmentAtOrAfter(history, t) { return history.length > 2 && isAscendingHistory(history) ? segmentBefore(history, t) : 0; }
/** Largest index i with i === 0 or history[i].t < t (the same index resolvePoseAt's linear walk finds). @param {ReadonlyArray<Readonly<{t:number}>>} history @param {number} t */
function segmentBefore(history, t) { let low = 0, high = history.length - 1; while (low < high) { const mid = (low + high + 1) >> 1; if (history[mid].t < t) low = mid; else high = mid - 1; } return low; }

/**
 * Resolve the interpolated pose at song time t for an ascending pose history.
 * t outside the history range clamps to the nearest stored pose.
 *
 * @param {ReadonlyArray<Readonly<{t:number, pose: ResolvedPose}>>} history
 * @param {number} t
 * @param {ReprojectEquipmentPose} [reprojectEquipmentPose]
 * @returns {ResolvedPose}
 */
export function resolvePoseAt(history, t, reprojectEquipmentPose) {
  // Without a reprojector (VR keeps the stored controller rotation) the pose at time t depends only
  // on the frozen history entries around t (the bracketing pair and the one before), which persist
  // across frames: cache per entry so every candidate note and later frames reuse it. Reprojected
  // (webcam) poses depend on per-frame state and are never cached.
  if (reprojectEquipmentPose) return resolvePoseAtUncached(history, t, reprojectEquipmentPose);
  // Same index as a linear walk (largest i with history[i].t < t, else 0) for the ascending histories this cache serves.
  const index = isAscendingHistory(history) ? segmentBefore(history, t) : linearSegmentBefore(history, t);
  const from = history[index]; const previous = history[index - 1] ?? null; const to = history[index + 1] ?? null;
  if (!Object.isFrozen(from) || t <= history[0].t || to === null) return resolvePoseAtUncached(history, t, undefined);
  let byTime = EntryPoses.get(from);
  // Neighbours are compared and stored by value, never as entry objects: a cached reference to an
  // older entry would chain entry to entry through this WeakMap and keep trimmed history alive.
  const prevT = previous?.t ?? null; const prevPose = previous?.pose ?? null;
  if (!byTime || byTime.toT !== to.t || byTime.toPose !== to.pose || byTime.prevT !== prevT || byTime.prevPose !== prevPose) { byTime = { toT: to.t, toPose: to.pose, prevT, prevPose, poses: new Map() }; EntryPoses.set(from, byTime); }
  const cached = byTime.poses.get(t);
  if (cached !== undefined) return cached;
  const resolved = resolvePoseAtUncached(history, t, undefined);
  byTime.poses.set(t, resolved);
  return resolved;
}
/** @typedef {{toT:number, toPose:ResolvedPose, prevT:number|null, prevPose:ResolvedPose|null, poses:Map<number, ResolvedPose>}} ResolvedAfter */
/** Entries not made by pushPoseHistory. @type {WeakMap<object, ResolvedAfter>} */
const resolvedPoseCache = new WeakMap();
/** @param {ReadonlyArray<Readonly<{t:number, pose: ResolvedPose}>>} history @param {number} t @param {ReprojectEquipmentPose} [reprojectEquipmentPose] @returns {ResolvedPose} */
function resolvePoseAtUncached(history, t, reprojectEquipmentPose) {
  if (t <= history[0].t) return history[0].pose;
  // Ascending: every earlier segment ends before t, so the walk's first match is at or after segmentBefore.
  for (let index = firstSegmentAtOrAfter(history, t); index < history.length - 1; index += 1) {
    const from = history[index]; const to = history[index + 1];
    if (t <= to.t) {
      if (t === to.t || to.t <= from.t) return to.pose;
      const duration = to.t - from.t;
      const p = (t - from.t) / duration;
      // Same pose as createResolvedEquipmentPose({ ...lerpResolvedEquipmentPose(from.pose, to.pose, p), anchor }),
      // built once without re-validating values that were already validated.
      const progress = Math.max(0, Math.min(1, p));
      if (!reprojectEquipmentPose) return interpolateResolvedEquipmentPoses(from.pose, to.pose, progress, Object.freeze(interpolateAnchorOnly(from, to, history[index - 1], p, duration)));
      const { anchor, tangent } = interpolatePoseAnchor(from, to, history[index - 1], p, duration);
      const reconstructed = interpolateResolvedEquipmentPoses(from.pose, to.pose, progress, anchor);
      return createResolvedEquipmentPose(reprojectEquipmentPose(reconstructed, Object.freeze({ timestampMs: t, tangent: Object.freeze(tangent) })));
    }
  }
  return history[history.length - 1].pose;
}

/**
 * Resolve only the causal anchor, without quaternion interpolation, pose
 * validation or equipment reprojection. Uses exactly the full pose's anchor
 * arithmetic and measured endpoint/clamp identity. History must be nonempty.
 * @param {ReadonlyArray<Readonly<{t:number, pose: ResolvedPose}>>} history
 * @param {number} t
 * @param {{sx:number,sy:number,sz:number}} [into] Receives an interpolated x/y/z instead of a new object, for readers that copy it at once.
 * @returns {Readonly<{x:number,y:number,z:number}>}
 */
export function resolvePoseAnchorAt(history, t, into) {
  if (t <= history[0].t) return history[0].pose.anchor;
  for (let index = firstSegmentAtOrAfter(history, t); index < history.length - 1; index += 1) {
    const from = history[index]; const to = history[index + 1];
    if (t <= to.t) {
      if (t === to.t || to.t <= from.t) return to.pose.anchor;
      const duration = to.t - from.t;
      const p = (t - from.t) / duration;
      if (into === undefined) return Object.freeze(interpolateAnchorOnly(from, to, history[index - 1], p, duration));
      interpolateAnchorInto(into, from, to, history[index - 1], p, duration);
      return /** @type {never} */ (undefined);
    }
  }
  return history[history.length - 1].pose.anchor;
}

/**
 * Shared causal Hermite arithmetic; keep its operation order identical for
 * equipment reconstruction and direction-only anchor reads.
 * @param {Readonly<{t:number,pose:ResolvedPose}>} from
 * @param {Readonly<{t:number,pose:ResolvedPose}>} to
 * @param {Readonly<{t:number,pose:ResolvedPose}> | undefined} previous
 * @param {number} p
 * @param {number} duration
 */
function interpolatePoseAnchor(from, to, previous, p, duration) {
  const a = from.pose.anchor, b = to.pose.anchor, before = previous && previous.t < from.t ? previous : undefined;
  const lead = before === undefined ? 0 : from.t - before.t;
  const q = before === undefined ? undefined : before.pose.anchor;
  const mx = startTangent(a.x, b.x, q?.x, lead, duration), my = startTangent(a.y, b.y, q?.y, lead, duration), mz = startTangent(a.z, b.z, q?.z, lead, duration);
  return {
    anchor: { x: hermite(a.x, b.x, mx, p), y: hermite(a.y, b.y, my, p), z: hermite(a.z, b.z, mz, p) },
    tangent: { x: hermiteVelocity(a.x, b.x, mx, p, duration), y: hermiteVelocity(a.y, b.y, my, p, duration), z: hermiteVelocity(a.z, b.z, mz, p, duration) }
  };
}
/** The anchor of interpolatePoseAnchor alone, for readers that never use the tangent.
 * @param {Readonly<{t:number,pose:ResolvedPose}>} from @param {Readonly<{t:number,pose:ResolvedPose}>} to @param {Readonly<{t:number,pose:ResolvedPose}> | undefined} previous @param {number} p @param {number} duration */
function interpolateAnchorOnly(from, to, previous, p, duration) {
  const a = from.pose.anchor, b = to.pose.anchor, before = previous && previous.t < from.t ? previous : undefined;
  const lead = before === undefined ? 0 : from.t - before.t;
  const q = before === undefined ? undefined : before.pose.anchor;
  return {
    x: hermite(a.x, b.x, startTangent(a.x, b.x, q?.x, lead, duration), p),
    y: hermite(a.y, b.y, startTangent(a.y, b.y, q?.y, lead, duration), p),
    z: hermite(a.z, b.z, startTangent(a.z, b.z, q?.z, lead, duration), p)
  };
}
/** interpolateAnchorOnly's x/y/z written into a caller record.
 * @param {Readonly<{t:number,pose:ResolvedPose}>} from @param {Readonly<{t:number,pose:ResolvedPose}>} to @param {Readonly<{t:number,pose:ResolvedPose}> | undefined} previous @param {number} p @param {number} duration */
function interpolateAnchorInto(into, from, to, previous, p, duration) {
  const a = from.pose.anchor, b = to.pose.anchor, before = previous && previous.t < from.t ? previous : undefined;
  const lead = before === undefined ? 0 : from.t - before.t;
  const q = before === undefined ? undefined : before.pose.anchor;
  into.sx = hermite(a.x, b.x, startTangent(a.x, b.x, q?.x, lead, duration), p);
  into.sy = hermite(a.y, b.y, startTangent(a.y, b.y, q?.y, lead, duration), p);
  into.sz = hermite(a.z, b.z, startTangent(a.z, b.z, q?.z, lead, duration), p);
}
/** @param {number} from @param {number} to @param {number | undefined} previous @param {number} lead @param {number} duration */
function startTangent(from, to, previous, lead, duration) {
  const delta = to - from;
  const secant = delta / duration;
  const prior = previous !== undefined ? (from - previous) / lead : secant;
  // Previous/current secants estimate the starting velocity; the ending
  // velocity is the current secant. Sign-preserving slopes capped at 3x,
  // with end slope 1x, keep coordinates between measured endpoints.
  // Equal endpoints stay fixed; two-point histories are exactly linear.
  const startSlope = secant === 0 ? 0 : Math.max(0, Math.min(3, (prior / secant + 1) / 2));
  return delta * startSlope;
}
/** @param {number} from @param {number} to @param {number} m0 @param {number} p */
function hermite(from, to, m0, p) {
  const m1 = to - from;
  return (2*p*p*p - 3*p*p + 1) * from + (p*p*p - 2*p*p + p) * m0 + (-2*p*p*p + 3*p*p) * to + (p*p*p - p*p) * m1;
}
/** @param {number} from @param {number} to @param {number} m0 @param {number} p @param {number} duration */
function hermiteVelocity(from, to, m0, p, duration) {
  const m1 = to - from;
  return ((6*p*p - 6*p) * from + (3*p*p - 4*p + 1) * m0 + (-6*p*p + 6*p) * to + (3*p*p - 2*p) * m1) / duration;
}

/**
 * Sample each segment's overlap, not its full-gap lattice. Endpoints and beat
 * center are explicit probes, so even a very narrow eligible slab is tested.
 * At most 24 subdivisions per overlapping segment; no extrapolation beyond
 * measured history. This is bounded approximation, not an analytic guarantee
 * for arbitrarily thin contacts or arbitrary projector functions.
 * @param {ReadonlyArray<Readonly<{t:number,pose:ResolvedPose}>>} history
 * @param {number} start
 * @param {number} end
 * @param {number} center
 * @param {SegmentMemo | null} [skip] Ascending histories only: segments (start entry -> end
 *   entry) whose times in (start entry, end entry] are left out, as isSkipped tells.
 * @param {(skip: WeakMap<object, any>, history: ReadonlyArray<any>, index: number) => boolean} [isSkipped]
 */
function overlapSampleTimes(history, start, end, center, skip = null, isSkipped = contactFreeSegment) {
  const times = acquireSampleTimes();
  // Ascending histories visit only entries/segments that can overlap [start, end]; same times.
  const ascending = isAscendingHistory(history);
  const first = ascending ? Math.max(0, segmentBefore(history, start) - 1) : 0;
  const lone = history.length === 1;
  if (lone && history[0].t >= start && history[0].t <= end) times.push(history[0].t);
  // A stored time ends the previous segment, so it is left out with that segment.
  let skipFrom = skip !== null && first > 0 && isSkipped(skip, history, first - 1);
  for (let index = first; index < history.length - 1; index += 1) {
    if (ascending && history[index].t > end) break;
    const from = history[index].t, to = history[index + 1].t;
    const skipped = skip !== null && isSkipped(skip, history, index);
    // Each stored time is pushed once, next to its own segment, so the list stays nearly sorted.
    const skipFromStart = skipFrom;
    if (from >= start && from <= end && !skipFromStart) times.push(from);
    skipFrom = skipped;
    const low = Math.max(start, from); const high = Math.min(end, to);
    if (low <= high && to > from) {
      // Dense VR histories (72-120 Hz, segments under 15 ms) need only 4 sub-steps (<4 ms apart);
      // webcam (~67 ms) and pointer (~17 ms) segments keep the original 24.
      const steps = to - from < 15 ? 4 : 24;
      for (let step = 0; step <= steps; step += 1) { const time = low + (high - low) * step / steps; if (time > from ? !skipped || time > to : !skipFromStart) times.push(time); }
      if (center >= low && center <= high && (center > from ? !skipped : !skipFromStart)) times.push(center);
    }
  }
  if (history.length > 1) { const newest = history[history.length - 1].t; if (newest >= start && newest <= end && !skipFrom) times.push(newest); }
  // Ascending, distinct: what the Set-then-sort produced. A Set stores -0 as +0, hence `+ 0`.
  for (let index = 1; index < times.length; index += 1) {
    const value = times[index];
    let at = index - 1;
    while (at >= 0 && times[at] > value) { times[at + 1] = times[at]; at -= 1; }
    times[at + 1] = value;
  }
  let kept = 0;
  for (let index = 0; index < times.length; index += 1) if (kept === 0 || !sameSampleTime(times[kept - 1], times[index])) times[kept++] = times[index] + 0;
  times.length = kept;
  return times;
}
/** Set membership equality (SameValueZero). @param {number} a @param {number} b */
function sameSampleTime(a, b) { return a === b || (a !== a && b !== b); }
/** Reused sample-time arrays; a caller releases its array when its loop ends (nested calls get their own). @type {number[][]} */
const freeSampleTimes = [];
function acquireSampleTimes() { const times = freeSampleTimes.pop() ?? []; times.length = 0; return times; }
/** @param {number[]} times */
function releaseSampleTimes(times) { if (freeSampleTimes.length < 8) freeSampleTimes.push(times); }

/**
 * True when no sample time of a Flow swept test can exist: an ascending history lies wholly
 * outside both the hit window [center - window, afterWindowMs ?? center + window] and the near
 * sub-window [center - window/4, center + window/4]. Then sweptSaberContactsFlowTarget returns
 * null without testing, so a caller may skip the note. Empty histories also return true.
 * @param {ReadonlyArray<Readonly<{t:number}>>} history
 * @param {number} center
 * @param {number} timingWindowMs
 * @param {number | null} [afterWindowMs]
 * @param {number} [earlyMs] How early the note can be hit (VR Flow: xrFlowEarlyWindowMs); defaults to the timing window.
 */
export function sweptFlowWindowMissesHistory(history, center, timingWindowMs, afterWindowMs = null, earlyMs = timingWindowMs) {
  if (history.length === 0) return true;
  if (!isAscendingHistory(history)) return false;
  const first = history[0].t, last = history[history.length - 1].t;
  const outside = (start, end) => end < first || start > last;
  return outside(center - earlyMs, afterWindowMs ?? center + timingWindowMs) && outside(center - timingWindowMs * 0.25, center + timingWindowMs * 0.25);
}

/**
 * True when no sample time of a Boxing swept test can exist (the early exit in
 * sweptGloveObbContactsBoxingTarget). Empty histories also return true.
 * @param {ReadonlyArray<Readonly<{t:number}>>} history
 * @param {number} center
 * @param {number} timingWindowMs
 * @param {number | null} [afterWindowMs]
 */
export function sweptBoxingWindowMissesHistory(history, center, timingWindowMs, afterWindowMs = null) {
  if (history.length === 0) return true;
  return isAscendingHistory(history) && ((afterWindowMs ?? center + timingWindowMs) < history[0].t || center - timingWindowMs > history[history.length - 1].t);
}
