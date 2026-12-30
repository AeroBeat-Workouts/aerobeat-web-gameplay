import assert from 'node:assert/strict';
import test from 'node:test';
import { createResolvedEquipmentPose, equipmentEulerDegreesToQuaternion } from '@aerobeat/web-contracts';
import { saberGeometry } from '@aerobeat/web-contracts/equipment-contracts';
import { createAeroGameplaySessionCoordinator, defaultFlowColliderSettings } from '../src/index.js';
import { xrFlowRowY } from '../src/flow-collider-collision.js';

// XR adaptation of the private fixture in scripts/validate-flow-direction-qualified-contact.js.
const hash = 'a'.repeat(64);
const contentHash = { schema: 'aerobeat/content_hash', version: 1, algorithm: 'sha256', value: hash };
const configIdentity = { schema: 'aerobeat/equipment_config_identity', version: 1, algorithm: 'sha256', value: 'd'.repeat(64) };
const variant = { variantId: 'cut', chartId: 'cut', mode: 'flow', rulesetId: 'flow_colliders_v1', recipeId: null, modifierIds: [], ranked: false, localOnly: true, mapHash: contentHash, scoreIdentityHash: contentHash, provenance: { kind: 'imported' } };
const clock = (ms, playing) => ({ contextTimeSeconds: ms / 1000, positionSeconds: ms / 1000, playing });
const input = latestEvidence => ({ sourceIdentity: 'xr', calibration: { calibrationId: 'cal', readiness: 'countdown' }, tracking: { gameplayPaused: false, freshCalibrationRequired: false }, countdownFrozen: false, latestEvidence, straightQualifications: [] });
function evidence(t, poses) {
  const anchor = (name, x, y) => ({ schema: 'aerobeat/body_grid_anchor_snapshot', version: 1, anchor: name, calibrationId: 'cal', measurementTimestampMs: t, valid: true, confidence: 1, rawX: .5, rawY: .5, x: (x + .5) / 4, y: (2.5 - y) / 3, cell: 5, subcell: 20 });
  return { schema: 'aerobeat/gameplay_evidence_snapshot', version: 1, calibrationId: 'cal', measuredSourceFrameId: `f${t}`, measurementTimestampMs: t, provenance: 'measured', activeBoxingActions: [], entries: [], anchors: [
    anchor('nose', 3, 2), anchor('left_shoulder', 0, 1), anchor('right_shoulder', 3, 1), anchor('left_elbow', 0, 1), anchor('right_elbow', 3, 1),
    ...poses.map(p => anchor(p.role, p.anchor.x, p.anchor.y))
  ] };
}

const arrows = ['right', 'up-right', 'up', 'up-left', 'left', 'down-left', 'down', 'down-right'];
function cut(hand, direction, gripTravel, tipTravel, duration, center = 1000, x = 1) {
  const coordinator = createAeroGameplaySessionCoordinator({ sessionId: 'tip', countdownStepMs: 1 });
  const event = { schema: 'aerobeat/resolved_content_event', version: 3, eventId: 'note', variantId: 'cut', chartId: 'cut', centerTimestampMs: 1000, sourceEventIds: ['source'], type: 'note', hand, placement: 5, direction };
  coordinator.configureContent({ packageId: 'fixture', selectedVariant: variant, resolvedEvents: [event],
    profileIdentity: { schema: 'aerobeat/prototype_tuning_identity', version: 1, profileId: 'profile', profileVersion: '1', contentHash: hash, class: 'between_run_ruleset', regenerationRequired: false },
    flowColliderSettings: { ...defaultFlowColliderSettings, colliderScale: 1, colliderDepthForward: 1, colliderDepthBackward: 0, timingWindowMs: 180, enforceAuthoredDirection: true } });
  coordinator.advance({ timestampMs: 0, clock: clock(0, false), input: input(null) });
  assert.equal(coordinator.requestStart(0, { schema: 'aerobeat/gameplay_session_start', version: 1, purpose: 'play', input: 'xr' }).accepted, true);
  for (const t of [1, 2, 3]) coordinator.advance({ timestampMs: t, clock: clock(0, false) });
  const heading = arrows.indexOf(direction) * 45;
  const radians = heading * Math.PI / 180;
  for (let t = 800; t <= 2100; t += 20) {
    const progress = Math.max(-.5, Math.min(.5, (t - center) / duration));
    const grip = gripTravel * progress;
    // Local +X points down -Z at 90° pitch. Rotate it to give the tip
    // exactly the requested XY displacement relative to the moving grip.
    const pitch = Math.acos((tipTravel - gripTravel) * progress / saberGeometry.length) * 180 / Math.PI;
    const equipmentPoses = ['left', 'right'].map(side => createResolvedEquipmentPose({
      role: `${side}_wrist`, mode: 'flow', scale: 1, configIdentity, geometryIdentity: 'aerobeat/saber_capsule_v1',
      anchor: side === hand ? { x: x + grip * Math.cos(radians), y: xrFlowRowY[1] + grip * Math.sin(radians), z: .65 } : { x: 3, y: 1, z: 0 },
      orientation: equipmentEulerDegreesToQuaternion({ x: 0, y: side === hand ? pitch : 90, z: heading })
    }));
    coordinator.advance({ timestampMs: t, clock: clock(t, true), input: input(evidence(t, equipmentPoses)), equipmentPoses });
  }
  const judgements = coordinator.getJudgements();
  coordinator.destroy();
  assert.equal(judgements.length, 1);
  return judgements[0];
}

function expectCut(judgement, expected) {
  assert.equal(judgement.result, expected === 'hit' ? 'hit' : 'miss', JSON.stringify(judgement.diagnostics));
  if (expected !== 'hit') {
    assert.equal(judgement.tier, 'miss');
    assert.deepEqual(judgement.diagnostics, [expected]);
  }
}
for (const hand of ['left', 'right']) {
  for (const direction of arrows) {
    for (const duration of [80, 240]) {
      for (const [name, grip, tip, expected] of [
        ['clean', .4, .4, 'hit'], ['wrist only', 0, .4, 'hit'],
        ['opposing grip', -.4, .3, 'hit'], ['opposing tip', .4, -.3, 'wrong_direction']
      ]) {
        test(`XR ${hand} ${direction} ${duration}ms ${name}`, () => expectCut(cut(hand, direction, grip, tip, duration), expected));
      }
    }
  }
  test(`XR ${hand} stationary`, () => expectCut(cut(hand, 'up', 0, 0, 80), 'wrong_direction'));
  test(`XR ${hand} stationary tip despite grip travel`, () => expectCut(cut(hand, 'up', .4, 0, 80), 'wrong_direction'));
  test(`XR ${hand} sub-threshold tip jitter`, () => expectCut(cut(hand, 'up', 0, .02, 80), 'wrong_direction'));
  test(`XR ${hand} rotation after window`, () => expectCut(cut(hand, 'up', 0, .4, 80, 1500), 'wrong_direction'));
  test(`XR ${hand} no contact`, () => expectCut(cut(hand, 'up', 0, .4, 80, 1000, 3), 'wrong_collider'));
}
