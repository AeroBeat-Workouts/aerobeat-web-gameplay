// @ts-check

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { colliderDefaultDepthWu, colliderSettingsDefaults, equipmentEulerDegreesToQuaternion, isColliderSettings, isPointInsideColliderBounds, resolveColliderBounds } from "@aerobeat/web-contracts";
import { flowSolidBladeRadiusWu, saberGeometry } from "@aerobeat/web-contracts/equipment-contracts";
import { beatInsideColliderDepth, colliderBackFaceTimestampMs, effectivePlayNoteAfterWindowMs, internalFlowFirstContactSliceT, sweptSaberContactsFlowTarget, equipmentPoseAnchorEpsilonWu, equipmentPoseContractsCommit, resolvedGloveObbContactsBoxingTarget, sweptGloveObbContactsBoxingTarget, resolvedSaberCapsuleContactsFlowTarget } from "../src/equipment-pose-collision.js";

import { createFlowColliderSettings, defaultFlowColliderSettings, flowColliderSettingsIdentity, xrFlowRowY } from "../src/flow-collider-collision.js";
import { createBoxingColliderSettings, defaultBoxingColliderSettings, boxingColliderSettingsIdentity } from "../src/boxing-collider-collision.js";

for (const [create, defaults, identity, modeDefault] of [[createFlowColliderSettings, defaultFlowColliderSettings, flowColliderSettingsIdentity, false], [createBoxingColliderSettings, defaultBoxingColliderSettings, boxingColliderSettingsIdentity, true]]) {
  const { colliderDepthBackwardAthleteFacing: omitted, ...legacy } = defaults;
  assert.equal(create(legacy).colliderDepthBackwardAthleteFacing, modeDefault);
  assert.equal(identity(legacy), identity(defaults), "default toggle preserves historical score identity");
  assert.notEqual(identity({ ...defaults, colliderDepthBackwardAthleteFacing: !modeDefault }), identity(defaults));
  assert.equal(identity({ ...defaults, colliderVisible: true }), identity(defaults), "visibility never scores");
  for (const invalid of [undefined, null, 0, 1, "true"]) assert.throws(() => create({ ...defaults, colliderDepthBackwardAthleteFacing: invalid }), TypeError);
  for (const facing of [false, true]) assert.equal(create({ ...defaults, colliderDepthBackwardAthleteFacing: facing }).colliderDepthBackwardAthleteFacing, facing);
}

const HASH = "c".repeat(64);
const identity = { schema: "aerobeat/equipment_config_identity", version: 1, algorithm: "sha256", value: HASH };
const orientation = (x = 0, y = 0, z = 0) => equipmentEulerDegreesToQuaternion({ x, y, z });
const pose = (role, mode, anchor, options = {}) => ({ role, mode, anchor, scale: options.scale ?? 1, orientation: options.orientation ?? orientation(), geometryIdentity: mode === "flow" ? "aerobeat/saber_capsule_v1" : "aerobeat/glove_obb_v1", configIdentity: identity });
const flowEvent = { centerTimestampMs: 1000, placement: 5 };
const boxingTarget = { centerTimestampMs: 1000, x: 1, y: 1 };
const flowContact = (entry, songTimeMs = 1000) => resolvedSaberCapsuleContactsFlowTarget(flowEvent, entry, songTimeMs, 180);
const boxingContact = (entry, songTimeMs = 1000) => resolvedGloveObbContactsBoxingTarget(boxingTarget, entry, songTimeMs, 180);

assert.equal(equipmentPoseContractsCommit, "a1c1fbc2a51bdc2eb0c63dc3a2b46ae2dd4f2296", "pose semantics stay pinned to latest contracts main");
assert.equal(equipmentPoseAnchorEpsilonWu, 1e-6, "the strict measured-anchor epsilon is documented and stable");

// Rear-direction toggle reaches both point and reconstructed sweep paths.
for (const facing of [false, true]) {
  const saber = pose("left_wrist", "flow", { x: 2, y: 1, z: 0 });
  const volume = { depthForward: 1, depthBackward: 1, depthBackwardAthleteFacing: facing };
  assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, saber, 1000, 180, volume), !facing, "Flow local rear reaches the cell; world +Z rear projects to hilt only");
  const sweep = sweptSaberContactsFlowTarget(flowEvent, [{ t: 990, pose: saber }, { t: 1010, pose: saber }], 180, volume);
  assert.equal(sweep != null && "firstContactMs" in sweep, !facing);
  const front = pose("left_wrist", "flow", { x: 0, y: 1, z: 0 }, { orientation: orientation(0, 0, 20) });
  assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, front, 1000, 180, volume), true, "rotated Flow front invariant across toggle");
  const frontHistory = [{ t: 1000, pose: front }];
  const frontContact = sweptSaberContactsFlowTarget(flowEvent, frontHistory, 180, volume);
  assert.equal(internalFlowFirstContactSliceT(flowEvent, frontHistory, 180, volume, frontContact), .5, "slice selects an actual contacting union part");
  const boxer = pose("left_wrist", "boxing", { x: 2.5, y: 1, z: 0 }, { orientation: orientation(0, -90, 0) });
  const gloveVolume = { depthForward: 1, depthBackward: 3, depthBackwardAthleteFacing: facing };
  const t = 1065; // existing rear attachment world Z=.39
  assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, boxer, t, 180, gloveVolume), !facing);
  assert.equal(sweptGloveObbContactsBoxingTarget(boxingTarget, [{ t, pose: boxer }], 180, gloveVolume) !== null, !facing);
  const straight = pose("left_wrist", "boxing", { x: 1, y: 1, z: 0 }, { orientation: orientation(0, -90, 0) });
  assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, straight, 1000, 180, gloveVolume), true, "Boxer front remains world-Z at either toggle");
}
const nearSaber = pose("left_wrist", "flow", { x: 1.7, y: 1, z: 0 });
const nearHistory = [{ t: 1000, pose: nearSaber }];
for (const facing of [false, true]) {
  const volume = { depthForward: 1, depthBackward: 1, depthBackwardAthleteFacing: facing };
  const result = sweptSaberContactsFlowTarget(flowEvent, nearHistory, 180, volume);
  assert.ok(result);
  assert.equal("nearMiss" in result, facing, "near diagnostics follow the same rear parts as scoring");
  if ("firstContactMs" in result) assert.equal(internalFlowFirstContactSliceT(flowEvent, nearHistory, 180, volume, result), .5, "split geometry slice uses a contacting part");
}
const bentBoxer = pose("left_wrist", "boxing", { x: 3, y: 1, z: 0 }, { orientation: orientation(0, -90, 0) });
const bentVolume = { scale: .1, depthForward: 3, depthBackward: 6, depthBackwardAthleteFacing: false };
assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, bentBoxer, 1000 - .65 / .006, 180, bentVolume), false, "space between bent cylinder arms is not hittable");
assert.equal(sweptGloveObbContactsBoxingTarget(boxingTarget, [{ t: 1000 - .65 / .006, pose: bentBoxer }], 180, bentVolume), null);

// Flow uses the exact transformed capsule projection for both roles and canonical scales.
for (const role of ["left_wrist", "right_wrist"]) {
  for (const scale of [0.75, 1, 2]) assert.equal(flowContact(pose(role, "flow", { x: 1, y: 1, z: 0 }, { scale })), true, `${role} scale ${scale} center contact`);
}
assert.equal(flowContact(pose("left_wrist", "flow", { x: 1.524, y: 1, z: 0 }, { orientation: orientation(0, 0, 0) })), true, "capsule radius exact touch counts");
assert.equal(flowContact(pose("left_wrist", "flow", { x: 1.524001, y: 1, z: 0 }, { orientation: orientation(0, 0, 0) })), false, "capsule radius just miss stays outside");
assert.equal(flowContact(pose("left_wrist", "flow", { x: 3, y: 0.5, z: 0 }, { orientation: orientation(0, 0, 0) })), false, "collinear but disjoint capsule axis cannot false-positive on a target edge");
assert.equal(flowContact(pose("right_wrist", "flow", { x: 2.5, y: 1, z: 0 }, { scale: 2, orientation: orientation(0, 0, 180) })), true, "Z swing rotates the projected saber into target");
assert.equal(flowContact(pose("right_wrist", "flow", { x: 2.5, y: 1, z: 0 }, { scale: 1, orientation: orientation(0, 0, 180) })), false, "scale-one Z swing cannot bridge scale-two reach");
assert.equal(flowContact(pose("left_wrist", "flow", { x: 1.524, y: 1, z: 0 }, { orientation: orientation(90, 0, 0) })), true, "local X roll leaves saber projection unchanged");
assert.equal(flowContact(pose("left_wrist", "flow", { x: 2.2, y: 1, z: 0 }, { orientation: orientation(0, 0, 180) })), true, "in-plane reversed saber reaches the target");
assert.equal(flowContact(pose("left_wrist", "flow", { x: 2.2, y: 1, z: 0 }, { orientation: orientation(0, 90, 180) })), false, "out-of-plane Y tilt shortens the same projected reach");
assert.equal(flowContact(pose("left_wrist", "flow", { x: 1, y: 1, z: 0 }, { scale: 0.75, orientation: orientation(25, 35, 65) })), true, "combined normalized quaternion resolves deterministically");
assert.equal(flowContact(pose("left_wrist", "flow", { x: 1, y: 1, z: 0 }), 820), true, "Flow early timing boundary is inclusive");
assert.equal(flowContact(pose("left_wrist", "flow", { x: 1, y: 1, z: 0 }), 1180.001), false, "Flow outside timing boundary misses");

// Boxing must scale its glove, not the target: the old target-scale OBB path
// incorrectly misses this contact at Scale .5 and accepts it at Scale 2.
const scaleEdge = pose("left_wrist", "boxing", { x: 1.65, y: 1, z: 0 });
assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, scaleEdge, 1000, 180, { scale: .5 }), true, "Scale .5 glove still reaches the fixed note edge");
assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, scaleEdge, 1000, 180, { scale: 1 }), true, "Scale 1 glove radius contacts fixed note rectangle");
assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, scaleEdge, 1000, 180, { scale: 2 }), true, "Scale 2 increases glove radius");

// The 3D cylinder tests the note at its moving Z. Wrist orientation rotates
// wearable art, never the scored cylinder's wrist-anchored world-Z axis.
for (const role of ["left_wrist", "right_wrist"]) {
  for (const scale of [0.75, 1, 2]) assert.equal(boxingContact(pose(role, "boxing", { x: 1, y: 1, z: 0 }, { scale })), true, `${role} scale ${scale} center contact`);
}
assert.equal(boxingContact(pose("left_wrist", "boxing", { x: 1.84, y: 1, z: 0 })), true, "cylinder radius exact XY touch counts");
assert.equal(boxingContact(pose("left_wrist", "boxing", { x: 1.840001, y: 1, z: 0 })), false, "outside radius misses");
const rotatedGloveCases = [
  { label: "identity", orientation: orientation() },
  { label: "X tilt", orientation: orientation(90, 0, 0) },
  { label: "Y tilt", orientation: orientation(0, -90, 0) },
  { label: "Z roll", orientation: orientation(0, 0, 90) },
  { label: "combined", orientation: orientation(25, 35, 65) }
];
for (const { label, orientation: gloveOrientation } of rotatedGloveCases) {
  for (const [x, expected] of [[1.84, true], [1.840001, false]]) {
    const entry = pose("right_wrist", "boxing", { x, y: 1, z: 0 }, { orientation: gloveOrientation });
    assert.equal(boxingContact(entry), expected, `${label}: wrist orientation cannot change XY edge contact`);
  }
  const offset = pose("left_wrist", "boxing", { x: 1, y: -.2, z: 0 }, { orientation: gloveOrientation });
  assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, offset, 1000, 180, { depthForward: 2, depthBackward: 0 }), false, `${label}: front depth cannot rotate into target Y`);
}
assert.equal(boxingContact(pose("right_wrist", "boxing", { x: 1.2, y: 1.1, z: 0 }, { scale: 0.75, orientation: orientation(25, 35, 65) })), true, "combined glove quaternion resolves deterministically");
assert.equal(boxingContact(pose("right_wrist", "boxing", { x: 1.9, y: 1.9, z: 0 }, { orientation: orientation(0, 0, 45) })), false, "circular corner misses outside true radius");
assert.equal(boxingContact(pose("left_wrist", "boxing", { x: 1, y: 1, z: 0 }), 820), false, "moving note Z=-1.08 is beyond front cap");
assert.equal(boxingContact(pose("left_wrist", "boxing", { x: 1, y: 1, z: 0 }), 1180), false, "moving note Z=+1.08 is beyond back cap");
assert.equal(boxingContact(pose("left_wrist", "boxing", { x: 1, y: 1, z: 0 }), 1180.001), false, "outside independent timing boundary misses");
// The authored target is a zero-thickness XY rectangle moving along song Z.
// A flat cap, unlike a capsule, cannot score any on-axis point just past it.
const flatCap = pose("left_wrist", "boxing", { x: 1, y: 1, z: 0 });
const flatVolume = { scale: 1, depthForward: 1, depthBackward: 0 };
for (const [label, z, expected] of [
  ["rear just outside", -.291, false], ["rear exactly on cap", -.29, true], ["rear just inside", -.289, true],
  ["front just inside", .389, true], ["front exactly on cap", .39, true], ["front just outside", .391, false]
]) {
  assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, flatCap, 1000 + z / .006, 180, flatVolume), expected, `${label}: no hemispherical cap extension`);
}
assert.equal(sweptGloveObbContactsBoxingTarget(boxingTarget, [{ t: 1000 + .391 / .006, pose: flatCap }], 180, flatVolume), null, "swept history cannot score just past the flat front cap");
assert.equal(sweptGloveObbContactsBoxingTarget(boxingTarget, [{ t: 1000 + .389 / .006, pose: flatCap }], 180, flatVolume)?.hitDepthHalf, "back", "swept history scores just inside the front cap");
assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, flatCap, 1000 + .391 / .006, 180, { ...flatVolume, scale: 9999999 }), false, "even huge finite radius cannot extend the flat cap axially");
// Both world-Z flat caps keep the same contact boundary under rotated art;
// a tilted wearable cannot shorten or extend the scored cap reach.
for (const { label, orientation: gloveOrientation } of rotatedGloveCases) {
  const rotated = { ...flatCap, orientation: gloveOrientation };
  for (const [z, expected] of [[-.291, false], [-.289, true], [.389, true], [.391, false]]) {
    assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, rotated, 1000 + z / .006, 180, flatVolume), expected, `${label}: fixed-Z cap at ${z}`);
  }
  for (const [songTimeMs, expected] of [[890, true], [1130, false]]) {
    assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, rotated, songTimeMs, 180, { depthForward: 2, depthBackward: 0 }), expected, `${label}: front reaches incoming -Z, not spent +Z`);
  }
}

// Flow remains XY-projected with its own timing slab. Boxing intersects a
// moving XY note face in 3D, with independent ±base timing eligibility.
const flowAt = pose("left_wrist", "flow", { x: 1, y: 1, z: 0 });
assert.equal(flowContact(flowAt, 819), false);
assert.equal(flowContact(flowAt, 820), true);
assert.equal(flowContact(flowAt, 1180), true);
assert.equal(flowContact(flowAt, 1180.001), false);
assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, flowAt, 640, 180, { depthForward: 2 }), false);
assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, pose("left_wrist", "flow", { x: 1.54, y: 1, z: 0 }), 1000, 180, { scale: 2 }), true);
const boxerAt = pose("left_wrist", "boxing", { x: 1, y: 1, z: 0 });
for (const volume of [{ depthForward: 0, depthBackward: 0 }, { depthForward: 2, depthBackward: 3 }]) {
  assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, boxerAt, 819, 180, volume), false, "depth cannot admit before base timing");
  assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, boxerAt, 1181, 180, volume), false, "depth cannot admit after base timing");
}
assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, boxerAt, 890, 180, { depthForward: 2, depthBackward: 0 }), true, "positive front reaches early incoming negative Z");
assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, boxerAt, 890, 180, { depthForward: 1, depthBackward: 2 }), false, "rear expansion alone cannot reach early incoming note");
assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, boxerAt, 1130, 180, { depthForward: 1, depthBackward: 0 }), false, "rear zero cannot reach late spent positive Z");
assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, boxerAt, 1130, 180, { depthForward: 1, depthBackward: 2 }), true, "positive rear reaches later spent moving Z");
assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, pose("left_wrist", "boxing", { x: 1.9, y: 1, z: 0 }), 1000, 180), false);
assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, pose("left_wrist", "boxing", { x: 1.9, y: 1, z: 0 }), 1000, 180, { scale: 2 }), true, "scale grows cylinder not authored rectangle");
assert.equal(beatInsideColliderDepth(1000, 640, 180), false, "a future note remains ineligible beyond its timing window");
assert.equal(beatInsideColliderDepth(1000, 820, 180), true, "Flow front face stays inclusive");
assert.equal(colliderBackFaceTimestampMs(1000, 180), 1180, "Flow note late bound uses only the timing window");
assert.equal(effectivePlayNoteAfterWindowMs(1000,180),2000,"Play note floor exceeds its normal late bound");
assert.equal(effectivePlayNoteAfterWindowMs(1000,300),2000,"larger note timing window still respects Play floor");
assert.equal(colliderDefaultDepthWu, 1.08, "shared contracts default face is 180ms × .006 WU/ms");
const sharedBounds = resolveColliderBounds({ mode: "flow", center: { x: 1, y: 1, z: 0 }, halfWidth: .5, halfHeight: .5, settings: { ...colliderSettingsDefaults.flow, colliderScale: 2, colliderDepthForward: 2, colliderDepthBackward: 1 }, timingWindowMs: 180, speedWuPerMs: .006 });
assert.deepEqual(sharedBounds, { minX: 0, maxX: 2, minY: 0, maxY: 2, minZ: -2.16, maxZ: 1.08 }, "contracts still resolve legacy world-Z bounds; these do not define Flow saber reach");
assert.equal(isPointInsideColliderBounds({ x: 1, y: 1, z: -2.16 }, sharedBounds), true, "contract world-Z front face inclusive");
const zeroRearContractSettings = { ...colliderSettingsDefaults.flow, colliderDepthBackward: 0 };
assert.equal(isColliderSettings(zeroRearContractSettings), true, "contract boundary accepts a Flow rear-zero setting without a gameplay clamp");
const zeroRearContractBounds = resolveColliderBounds({ mode: "flow", center: { x: 1, y: 1, z: 0 }, halfWidth: 0.5, halfHeight: 0.5, settings: zeroRearContractSettings, timingWindowMs: 180, speedWuPerMs: 0.006 });
assert.equal(zeroRearContractBounds.maxZ, 0, "contract resolves a genuine rear-zero face, not a hidden one-factor fallback");
assert.equal(isPointInsideColliderBounds({ x: 1, y: 1, z: 0 }, zeroRearContractBounds), true, "the zero face itself remains inclusive");
assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, flowAt, 750, 250, { depthForward: 2 }), true, "Flow inclusive independent timing persists");
assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, boxerAt, 750, 250, { depthForward: 2 }), false, "Boxing longer cylinder still cannot reach distant early Z");
assert.equal(resolvedGloveObbContactsBoxingTarget(boxingTarget, boxerAt, 1250.001, 250, { depthBackward: 3 }), false, "Boxing depth cannot extend independent timing");

// The private visual slice uses the exact swept hit and the resolved contact-time
// blade, never a stale wrist or the latest pose. These also cover axis glyphs.
const slice = (entry, direction = "right", volume = {}, time = 1000) => {
  const event = { ...flowEvent, direction };
  const history = [{ t: time, pose: entry }];
  const hit = sweptSaberContactsFlowTarget(event, history, 180, volume);
  return internalFlowFirstContactSliceT(event, history, 180, volume, hit);
};
const close = (actual, expected, label) => assert.ok(actual !== null && Math.abs(actual - expected) < 1e-6, `${label}: expected ${expected}, got ${actual}`);
close(slice(pose("left_wrist", "flow", { x: 1, y: 1, z: 0 })), 0.5, "right arrow centered overlapping blade chooses cell-center locus");
close(slice(pose("left_wrist", "flow", { x: 1, y: 1.3, z: 0 }), "up"), 0.8, "up arrow uses positive judge Y");
close(slice(pose("left_wrist", "flow", { x: 1, y: 1.3, z: 0 }), "up-right"), 0.65, "diagonal arrow projects on normalized cell diagonal");
close(slice(pose("left_wrist", "flow", { x: 1, y: 1, z: 0 }), null), 0.5, "directionless orb uses midpoint");
const scaledBlade = pose("left_wrist", "flow", { x: 1.4, y: 1, z: 0 }, { scale: 2 });
close(slice(scaledBlade, "right", { scale: 2 }), 0.85, "Flow scale grows blade radius without changing cell glyph coordinates");
assert.equal(slice(scaledBlade, "right", { scale: 2 }), slice(scaledBlade), "Flow scale does not expand the note cell");
close(slice(pose("left_wrist", "flow", { x: 1, y: 1.52, z: 0 }, { orientation: orientation(0, 0, 90) }), "up"), 0.85, "XY rotation changes projected blade contact locus");
close(slice(pose("left_wrist", "flow", { x: 1, y: 1, z: 0 }, { orientation: orientation(0, 90, 0) })), 0.5, "Z tilt shortens projected blade");
// The same canonical capsule scores at both hilt and tip, early and late.
// Behind-hilt near evidence must remain geometrically false, not a fake hit.
for (const [label, anchorX, orientationZ] of [
  ["hilt", 1.35, 0], ["tip", 0.22, 0]
]) {
  for (const t of [900, 1100]) {
    const blade = pose("left_wrist", "flow", { x: anchorX, y: 1, z: 0 }, { orientation: orientation(0, 0, orientationZ) });
    const swept = sweptSaberContactsFlowTarget(flowEvent, [{ t, pose: blade }], 180);
    assert.equal(flowContact(blade, t), true, `${label} ${t}: canonical capsule contacts`);
    assert.equal(swept?.firstContactMs, t, `${label} ${t}: swept contact keeps its true time`);
    assert.equal(swept?.hitDepthHalf, t < 1000 ? "front" : "back", `${label} ${t}: temporal diagnostic remains honest`);
  }
}
// Flow Scale multiplies the solid blade radius, not the cell target. Zero
// disables scoring even when its collapsed axis lies inside the target.
assert.equal(flowSolidBladeRadiusWu, 0.024);
const edgeBlade = pose("left_wrist", "flow", { x: 1, y: 1.525, z: 0 });
for (const scale of [0, 0.00001, 1]) assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, edgeBlade, 1000, 180, { scale, depthForward: 1, depthBackward: 0 }), false, `Flow Scale${scale} has no solid blade overlap`);
assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, edgeBlade, 1000, 180, { scale: 2, depthForward: 1, depthBackward: 0 }), true, "Flow Scale2 grows the scored saber radius rather than note target");
assert.equal(sweptSaberContactsFlowTarget(flowEvent, [{ t: 1000, pose: edgeBlade }], 180, { scale: 2, depthForward: 1, depthBackward: 0 })?.firstContactMs, 1000, "swept scoring uses solid blade radius");
assert.equal(slice(edgeBlade, "up", { scale: 1, depthForward: 1, depthBackward: 0 }), null, "noncontact solid blade has no slice hint");
assert.ok(slice(edgeBlade, "up", { scale: 2, depthForward: 1, depthBackward: 0 }) !== null, "scaled solid blade contact supplies aligned slice hint");
assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, pose("left_wrist", "flow", { x: 1, y: 1, z: 0 }), 1000, 180, { scale: 0, depthForward: 1, depthBackward: 0 }), false, "Scale0 never scores even inside note");
const pointBlade = pose("left_wrist", "flow", { x: 1, y: 1, z: 0 });
assert.equal(sweptSaberContactsFlowTarget(flowEvent, [{ t: 1000, pose: pointBlade }], 180, { scale: 0 }), null, "Scale0 swept contact and Almost are absent");
const crossingBladeHistory = [{ t: 900, pose: pose("left_wrist", "flow", { x: -.5, y: 1, z: 0 }) }, { t: 1000, pose: pointBlade }];
assert.equal(sweptSaberContactsFlowTarget(flowEvent, crossingBladeHistory, 180, { scale: 0, depthForward: 1, depthBackward: 0 }), null, "Scale0 swept axis crosses a note but yields neither contact nor Almost");
assert.ok(sweptSaberContactsFlowTarget(flowEvent, crossingBladeHistory, 180, { scale: 1, depthForward: 1, depthBackward: 0 })?.firstContactMs >= 900, "the same nonzero swept axis really crosses that note");
assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, pointBlade, 1000, 180, { scale: 1, depthForward: 0, depthBackward: 0 }), true, "zero/zero reach is a sphere at hilt when radius positive");
assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, pointBlade, 1000, 180, { scale: 0, depthForward: 0, depthBackward: 0 }), false, "zero/zero reach and zero radius cannot score");
for (const value of [0, .00001, 9999999]) {
  assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, pointBlade, 1000, 180, { scale: value, depthForward: value, depthBackward: value }), value !== 0, `finite Scale/Depth ${value} changes real scored saber contact`);
}
assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, edgeBlade, 1000, 180, { scale: 9999999, depthForward: 0, depthBackward: 0 }), true, "huge finite radius can score off-center without widening target");
assert.throws(() => resolvedSaberCapsuleContactsFlowTarget(flowEvent, pointBlade, 1000, 180, { depthForward: Number.MAX_VALUE, depthBackward: Number.MAX_VALUE }), /(?:saber_collider|collider_part)_geometry_nonfinite/u, "derived saber length overflow rejects instead of scoring corrupt geometry");
assert.throws(() => sweptSaberContactsFlowTarget(flowEvent, [{ t: 1000, pose: pointBlade }], 180, { depthForward: Number.MAX_VALUE, depthBackward: Number.MAX_VALUE }), /(?:saber_collider|collider_part)_geometry_nonfinite/u, "swept overflow rejects too");
assert.throws(() => resolvedSaberCapsuleContactsFlowTarget(flowEvent, pose("left_wrist", "flow", { x: 1, y: 1, z: 0 }, { scale: 100 }), 1000, 180, { scale: Number.MAX_VALUE }), /(?:saber_collider|collider_part)_geometry_nonfinite/u, "derived scored radius overflow rejects");
for (const key of ["scale", "depthForward", "depthBackward"]) for (const bad of [-1, NaN, Infinity]) {
  assert.throws(() => resolvedSaberCapsuleContactsFlowTarget(flowEvent, pointBlade, 1000, 180, { [key]: bad }), /saber_collider_settings_invalid/u, `invalid ${key} fails before scoring`);
}
// Reach factors change the pose-axis capsule, not the Flow note timing slab.
const temporalBlade = pose("left_wrist", "flow", { x: 1, y: 1, z: 0 });
for (const volume of [{ depthForward: 0.25, depthBackward: 0 }, { depthForward: 1, depthBackward: 1 }, { depthForward: 4, depthBackward: 4 }]) {
  assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, temporalBlade, 820, 180, volume), true, "early boundary remains inclusive regardless of reach");
  assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, temporalBlade, 819.999, 180, volume), false, "longer blade cannot admit an earlier note");
  assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, temporalBlade, 1180, 180, volume), true, "rear zero still permits inclusive late hits");
  assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, temporalBlade, 1180.001, 180, volume), false, "longer rear cannot delay the note deadline");
  assert.equal(sweptSaberContactsFlowTarget(flowEvent, [{ t: 1180, pose: temporalBlade }], 180, volume)?.firstContactMs, 1180, "swept rear-zero late contact stays hittable");
  assert.equal(sweptSaberContactsFlowTarget(flowEvent, [{ t: 1180.001, pose: temporalBlade }], 180, volume), null, "swept longer blade cannot extend timing");
}
assert.equal(effectivePlayNoteAfterWindowMs(1000, 300), 2000, "Play note deadline is independent of blade length");
// A unit front ends at the contracted visible tip; rear zero is exactly the hilt.
assert.equal(saberGeometry.length, 0.75, "the test measures visible local +X reach");
for (const [label, x] of [["hilt", 1.5 + flowSolidBladeRadiusWu], ["tip", .5 - saberGeometry.length - flowSolidBladeRadiusWu]]) {
  const volume = { scale: 1, depthForward: 1, depthBackward: 0 };
  const at = (anchorX) => pose("left_wrist", "flow", { x: anchorX, y: 1, z: 0 });
  const outerX = label === "hilt" ? x + .000001 : x - .000001;
  assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, at(x), 1000, 180, volume), true, `exact ${label} boundary at solid blade radius touches the unchanged cell`);
  assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, at(outerX), 1000, 180, volume), false, `${label} one microunit beyond the solid radius misses`);
  assert.equal(sweptSaberContactsFlowTarget(flowEvent, [{ t: 1000, pose: at(x) }], 180, volume)?.firstContactMs, 1000, `${label} exact boundary scores in swept Play geometry`);
  assert.equal(sweptSaberContactsFlowTarget(flowEvent, [{ t: 1000, pose: at(outerX) }], 180, volume)?.nearMiss, true, `${label} just beyond boundary is only near`);
  assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, at(x), 1000, 180, { ...volume, scale: 0 }), false, `${label} scored boundary disables with Flow Scale0`);
}
for (const [label, angle, anchor] of [["hand-up", 90, { x: 1, y: -0.48, z: 0 }], ["hand-down", -90, { x: 1, y: 2.48, z: 0 }]]) {
  const blade = pose("left_wrist", "flow", anchor, { orientation: orientation(0, 0, angle) });
  const at = (volume) => resolvedSaberCapsuleContactsFlowTarget(flowEvent, blade, 1000, 180, volume);
  const swept = (volume) => sweptSaberContactsFlowTarget(flowEvent, [{ t: 1000, pose: blade }], 180, volume);
  assert.equal(at({ depthForward: 1, depthBackward: 0 }), false, `${label}: visible unit tip ends short of target`);
  assert.equal(at({ depthForward: 1.5, depthBackward: 0 }), true, `${label}: longer forward blade reaches target`);
  assert.equal(swept({ depthForward: 1, depthBackward: 0 })?.nearMiss, true, `${label}: shorter tip is near but not a hit`);
  assert.equal(slice(blade, angle > 0 ? "up" : "down", { depthForward: 1, depthBackward: 0 }), null, `${label}: short noncontact has no slice hint`);
  assert.equal(swept({ depthForward: 1.5, depthBackward: 0 })?.firstContactMs, 1000, `${label}: longer tip scores swept contact`);
  assert.ok(slice(blade, angle > 0 ? "up" : "down", { depthForward: 1.5, depthBackward: 0 }) !== null, `${label}: extended contact supplies a slice hint`);
}
const rearPose = pose("left_wrist", "flow", { x: 1.7, y: 1, z: 0 });
assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, rearPose, 1000, 180, { depthForward: 1, depthBackward: 0 }), false, "rear zero starts at hilt, without hidden backward blade");
assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, rearPose, 1000, 180, { depthForward: 1, depthBackward: 1 }), true, "positive rear reaches behind hilt");
assert.deepEqual(sweptSaberContactsFlowTarget(flowEvent, [{ t: 1000, pose: rearPose }], 180, { depthForward: 1, depthBackward: 0 }), { nearMiss: true, firstNearMs: 1000 }, "rear zero retains Almost near evidence rather than a false hit");
assert.equal(sweptSaberContactsFlowTarget(flowEvent, [{ t: 1000, pose: rearPose }], 180, { depthForward: 1, depthBackward: 1 })?.firstContactMs, 1000, "positive rear turns that near into real contact");
assert.equal(slice(rearPose, "right", { depthForward: 1, depthBackward: 0 }), null, "hilt-only near has no misleading slice hint");
assert.ok(slice(rearPose, "right", { depthForward: 1, depthBackward: 1 }) !== null, "rearward scoring contact has a slice hint on that same capsule");
const frontPose = pose("left_wrist", "flow", { x: -0.05, y: 1, z: 0 });
assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, frontPose, 1000, 180, { depthForward: 0.25, depthBackward: 0 }), false, "shortened forward reach cannot touch beyond its tip");
assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, frontPose, 1000, 180, { depthForward: 1, depthBackward: 0 }), true, "unit forward reaches visible tip at 0.75 times pose scale");
const scaledFrontPose = pose("left_wrist", "flow", { x: -0.95, y: 1, z: 0 }, { scale: 2 });
assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, scaledFrontPose, 1000, 180, { depthForward: 0.5, depthBackward: 0 }), false, "shortened scaled blade stops before target");
assert.equal(resolvedSaberCapsuleContactsFlowTarget(flowEvent, scaledFrontPose, 1000, 180, { depthForward: 1, depthBackward: 0 }), true, "unit forward multiplies the contracted tip by pose scale");
const behindHilt = pose("left_wrist", "flow", { x: 1.7, y: 1, z: 0 });
assert.equal(flowContact(behindHilt), false, "behind hilt at 0.2 WU from cell edge never collides");
assert.deepEqual(sweptSaberContactsFlowTarget(flowEvent, [{ t: 1000, pose: behindHilt }], 180), { nearMiss: true, firstNearMs: 1000 }, "strict spatial near band and quarter timing classify behind-hilt noncontact");
assert.equal(sweptSaberContactsFlowTarget(flowEvent, [{ t: 1100, pose: behindHilt }], 180), null, "same near geometry outside quarter timing earns nothing");
assert.equal(sweptSaberContactsFlowTarget(flowEvent, [{ t: 1000, pose: pose("left_wrist", "flow", { x: 2.1, y: 1, z: 0 }) }], 180), null, "far geometry does not acquire near credit");

const movingEvent = { ...flowEvent, direction: "right" };
const movingHistory = [
  { t: 900, pose: pose("left_wrist", "flow", { x: -1, y: 1, z: 0 }) },
  { t: 1100, pose: pose("left_wrist", "flow", { x: 1, y: 1, z: 0 }) }
];
const firstHit = sweptSaberContactsFlowTarget(movingEvent, movingHistory, 180);
assert.ok(firstHit && "firstContactMs" in firstHit && firstHit.firstContactMs > 900 && firstHit.firstContactMs < 1100, "first contact is sampled between frames");
const firstSlice = internalFlowFirstContactSliceT(movingEvent, movingHistory, 180, {}, firstHit);
assert.ok(firstSlice !== null && firstSlice < slice(movingHistory[1].pose), "interpolated first sampled contact differs from latest blade pose");
assert.equal(internalFlowFirstContactSliceT(movingEvent, movingHistory, 180, {}, null), null, "no hit is not a slice");
assert.equal(internalFlowFirstContactSliceT(movingEvent, movingHistory, 180, {}, { nearMiss: true, firstNearMs: 1000 }), null, "near miss is not a hit");
assert.equal(internalFlowFirstContactSliceT(movingEvent, movingHistory, 180, {}, { firstContactMs: NaN, hitDepthHalf: "back" }), null, "nonfinite contact fails closed");
assert.equal(internalFlowFirstContactSliceT(movingEvent, movingHistory, 180, {}, { firstContactMs: 2000, hitDepthHalf: "back" }), null, "out-of-window contact fails closed");
assert.equal(slice(pose("left_wrist", "flow", { x: 3, y: 1, z: 0 })), null, "wrong-cell miss has no slice");

const implementation = await readFile(new URL("../src/equipment-pose-collision.js", import.meta.url), "utf8");
assert.doesNotMatch(implementation, /\.glb|\.gltf|mesh|modelBounds/iu, "collision math is GLB/model independent");
console.log("Resolved equipment pose collision validation passed.");

// zguc4: VR Flow notes have depth. Derrick's wide edge swings crossed the cell 8-10 cm off the
// note's zero-thickness plane and missed. A blade sweeping down through the far-right cell while
// 0.15 WU in front of the note plane now hits, as it does in VR Boxing (target halfDepth).
{
  const center = 1000, edgeNote = { centerTimestampMs: center, placement: 7 };
  const history = Object.freeze(Array.from({ length: 33 }, (_, i) => {
    const t = center - 176 + i * 11;
    return Object.freeze({ t, pose: pose("right_wrist", "flow", { x: 2.5, y: 1 - (t - center) * 0.05, z: 0.15 }) });
  }));
  const volume = { scale: 0.5, depthForward: 1, depthBackward: 0 };
  const swept = sweptSaberContactsFlowTarget(edgeNote, history, 180, volume, null, undefined, undefined, undefined, true);
  assert.ok(swept !== null && "firstContactMs" in swept, "VR Flow: a swing crossing the cell just off the note plane hits");
  const at = (z) => Object.freeze(history.map((entry) => Object.freeze({ t: entry.t, pose: pose("right_wrist", "flow", { ...entry.pose.anchor, z }) })));
  const hits = (z) => { const r = sweptSaberContactsFlowTarget(edgeNote, at(z), 180, volume, null, undefined, undefined, undefined, true); return r !== null && "firstContactMs" in r; };
  // 5ovqk: Beat Saber's box reaches 0.25 m (0.417 cell) toward the player and is 1 m (1.667 cells) deep.
  assert.ok(hits(0.9), "VR Flow: a cut 0.54 m nearer the body than the note plane hits (Derrick's typical cut)");
  assert.ok(!hits(-0.6), "VR Flow: a swing 0.36 m beyond the note plane misses");
  assert.ok(!hits(1.4), "VR Flow: a swing 0.84 m nearer the body than the note plane misses");
  console.log("ok zguc4/5ovqk VR Flow note depth");
}

// 5ovqk: VR Flow note face is Beat Saber's 0.8 m x 0.5 m (1.333 x 0.833 cells): wider than a cell,
// shorter than a cell. A vertical swing 0.15 cell past the side edge hits; a horizontal swing 0.15
// cell past the top edge misses.
{
  const center = 1000, note = { centerTimestampMs: center, placement: 5 }; // cell centre (1, 1)
  const volume = { scale: 0.5, depthForward: 1, depthBackward: 0 };
  const sweep = (fn) => Object.freeze(Array.from({ length: 33 }, (_, i) => { const t = center - 176 + i * 11; return Object.freeze({ t, pose: fn(t) }); }));
  const result = (h) => sweptSaberContactsFlowTarget(note, h, 180, volume, null, undefined, undefined, undefined, true);
  const vertical = sweep((t) => pose("right_wrist", "flow", { x: 1.65, y: 1 - (t - center) * 0.05, z: 0 }, { orientation: orientation(0, 0, 90) }));
  const sideHit = result(vertical);
  assert.ok(sideHit !== null && "firstContactMs" in sideHit, "VR Flow: 0.15 cell past the side edge is inside Beat Saber's wider face");
  const above = sweep((t) => pose("right_wrist", "flow", { x: 0.8 - (t - center) * 0.05, y: 1.65, z: 0 }));
  const topMiss = result(above);
  assert.ok(topMiss === null || !("firstContactMs" in topMiss), "VR Flow: 0.15 cell above the cell is outside Beat Saber's shorter face");
  console.log("ok 5ovqk VR Flow note face");
}

// 5ovqk: VR Flow rows sit at Beat Saber's heights relative to the calibrated shoulder (judge Y 1):
// middle 4 cm below it, bottom 0.55 m below the middle, top 0.50 m above it. For a 1.44 m
// shoulder that is 0.85 / 1.40 / 1.90 m. A horizontal swing at the new top-row height hits a top
// note; the same swing at the old uniform height (Y 2, 14 cm higher than Beat Saber's) misses its
// lower half-face. Webcam keeps the uniform grid. Direction tolerance is Beat Saber's ±60°.
{
  const metres = (y) => 1.44 + (y - 1) * 0.6;
  assert.deepEqual(xrFlowRowY.map((y) => Math.round(metres(y) * 1000) / 1000), [1.9, 1.4, 0.85], "VR Flow rows at Beat Saber's 1.90 / 1.40 / 0.85 m for a 1.44 m shoulder");
  assert.equal(defaultFlowColliderSettings.directionToleranceDegrees, 60, "Beat Saber's ±60° cut-direction allowance");
  const center = 1000, note = { centerTimestampMs: center, placement: 1 };
  const volume = { scale: 0.5, depthForward: 1, depthBackward: 0 };
  const swingAt = (y) => Object.freeze(Array.from({ length: 33 }, (_, i) => { const t = center - 176 + i * 11; return Object.freeze({ t, pose: pose("right_wrist", "flow", { x: 0.2 + (t - center) * 0.01, y, z: 0 }) }); }));
  const vr = (h) => { const r = sweptSaberContactsFlowTarget(note, h, 180, volume, null, undefined, undefined, undefined, true); return r !== null && "firstContactMs" in r; };
  assert.ok(vr(swingAt(xrFlowRowY[0])), "VR Flow: a swing at Beat Saber's top-row height hits a top note");
  assert.ok(!vr(swingAt(2.25)), "VR Flow: a swing at the old top row's upper edge misses the lower Beat Saber row");
  const cam = (h) => { const r = sweptSaberContactsFlowTarget(note, h, 180, volume); return r !== null && "firstContactMs" in r; };
  assert.ok(cam(swingAt(2.25)), "webcam Flow keeps the uniform grid (top row at Y 2)");
  console.log("ok 5ovqk VR Flow Beat Saber rows and ±60°");
}

// Webcam Flow on the shared collider system (Derrick, Dec 24): the note box's depth is its timing
// window, so a blade on the hit plane meets it from the window start until the late allowance and
// never outside it; a blade one cell over still misses.
{
  const center = 1000, note = { centerTimestampMs: center, placement: 5 };
  const volume = { scale: 1, depthForward: 1, depthBackward: 0 };
  const at = (t, x) => Object.freeze([Object.freeze({ t, pose: pose("left_wrist", "flow", { x, y: 1, z: 0 }) })]);
  const hit = (t, x = 1, late = null) => { const r = sweptSaberContactsFlowTarget(note, at(t, x), 180, volume, late, undefined, undefined, undefined, "webcam"); return r !== null && "firstContactMs" in r; };
  assert.ok(hit(821) && hit(1179), "webcam: inside ±180 ms hits");
  assert.ok(!hit(815), "webcam: before the window misses");
  assert.ok(hit(1900, 1, 2000), "webcam: Play's late allowance still hits");
  assert.ok(!hit(1000, 3.2), "webcam: a blade a cell away misses");
  console.log("ok webcam Flow timing-depth note box");
}

// 5ovqk: VR Flow notes can be cut up to 250 ms early (Derrick cuts a median 125 ms early and missed
// many at 195-250 ms; Beat Saber lets notes be cut early). Late stays 180 ms; webcam keeps ±180 ms.
{
  const center = 1000, note = { centerTimestampMs: center, placement: 5 };
  const volume = { scale: 0.5, depthForward: 1, depthBackward: 0 };
  // A blade held on the note's cell centre, at the depth the note box occupies at that moment.
  const at = (t) => Object.freeze([Object.freeze({ t, pose: pose("right_wrist", "flow", { x: 0.7, y: xrFlowRowY[1], z: (t - center) * 0.006 + 0.417 }, { orientation: orientation(0, 0, 90) }) })]);
  const hit = (t, solid) => { const r = sweptSaberContactsFlowTarget(note, at(t), 180, volume, null, undefined, undefined, undefined, solid); return r !== null && "firstContactMs" in r; };
  assert.ok(hit(760, true), "VR Flow: 240 ms early hits");
  assert.ok(!hit(745, true), "VR Flow: 255 ms early misses");
  assert.ok(!hit(1185, true), "VR Flow: late stays 180 ms");
  const flat = (t) => { const r = sweptSaberContactsFlowTarget(note, Object.freeze([Object.freeze({ t, pose: pose("right_wrist", "flow", { x: 0.7, y: 1, z: 0 }, { orientation: orientation(0, 0, 90) }) })]), 180, volume); return r !== null && "firstContactMs" in r; };
  assert.ok(flat(830) && !flat(760), "webcam keeps the 180 ms early window");
  console.log("ok 5ovqk VR Flow 250 ms early window");
}
