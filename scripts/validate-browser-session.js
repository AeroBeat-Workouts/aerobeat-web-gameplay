// @ts-check

import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { chromium } from "playwright";

const gameplayRoot = resolve(".");
const contractsRoot = resolve("../aerobeat-web-contracts");
const hashRoot = resolve("../aerobeat-web-hash");
const server = createServer(async (request, response) => {
  try {
    const path = request.url === "/" ? null : request.url?.split("?")[0] ?? null;
    if (path === null) {
      response.setHeader("content-type", "text/html; charset=utf-8");
      response.end(`<!doctype html><meta charset="utf-8"><script type="importmap">{"imports":{"@aerobeat/web-contracts":"/contracts/src/index.js","@aerobeat/web-contracts/equipment-contracts":"/contracts/src/equipment-contracts.js","@aerobeat/web-contracts/equipment-pose-contracts":"/contracts/src/equipment-pose-contracts.js","@aerobeat/web-contracts/obstacle-contracts":"/contracts/src/obstacle-contracts.js","@aerobeat/web-hash":"/hash/src/index.js"}}</script><script type="module">
        import { createResolvedEquipmentPose } from "@aerobeat/web-contracts/equipment-pose-contracts";
        import { createAeroGameplaySessionCoordinator, createAeroPrototypeProfileRegistry } from "/gameplay/src/index.js";
        const HASH = "a".repeat(64);
        const equipmentConfigIdentity = Object.freeze({ schema: "aerobeat/equipment_config_identity", version: 1, algorithm: "sha256", value: "b".repeat(64) });
        const runtime = createAeroGameplaySessionCoordinator({ sessionId: "browser" });
        const variant = { variantId: "browser-variant", chartId: "browser-chart", mode: "boxing", rulesetId: "boxing_semantic_track_v1", recipeId: "row_family_balanced_height_v1", modifierIds: [], ranked: false, mapHash: { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: HASH }, scoreIdentityHash: { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: HASH }, provenance: { kind: "authored" } };
        const clock = (positionMs, playing) => ({ contextTimeSeconds: positionMs / 1000, positionSeconds: positionMs / 1000, playing });
        const input = (calibrationId, paused = false, fresh = false) => ({ calibration: { calibrationId, readiness: fresh ? "calibration_required" : "countdown" }, tracking: { gameplayPaused: paused, freshCalibrationRequired: fresh }, countdownFrozen: paused, latestEvidence: null, straightQualifications: [] });
        const measuredAnchor = (anchor, calibrationId, measurementTimestampMs, sx, sy) => ({ schema: "aerobeat/body_grid_anchor_snapshot", version: 1, anchor, calibrationId, measurementTimestampMs, valid: true, confidence: 1, rawX: (sx + 0.5) / 4, rawY: (2.5 - sy) / 3, x: (sx + 0.5) / 4, y: (2.5 - sy) / 3, cell: 5, subcell: 20 });
        const colliderFrame = (calibrationId, measurementTimestampMs, mode = "flow") => {
          const positions = { nose: [3, 2], left_shoulder: [0, 0], right_shoulder: [3, 0], left_elbow: [0, 0], right_elbow: [3, 0], left_wrist: [-0.4, 1], right_wrist: [3.4, 1] };
          const anchors = Object.entries(positions).map(([anchor, [sx, sy]]) => measuredAnchor(anchor, calibrationId, measurementTimestampMs, sx, sy));
          const latestEvidence = { schema: "aerobeat/gameplay_evidence_snapshot", version: 1, calibrationId, measuredSourceFrameId: "browser-frame-" + measurementTimestampMs, measurementTimestampMs, provenance: "measured", activeBoxingActions: [], anchors, entries: [] };
          const equipmentPoses = ["left_wrist", "right_wrist"].map((role) => {
            const wrist = anchors.find((entry) => entry.anchor === role);
            return createResolvedEquipmentPose({ role, mode, anchor: { x: wrist.x * 4 - 0.5, y: 2.5 - wrist.y * 3, z: 0 }, scale: 1, orientation: { x: 0, y: 0, z: 0, w: 1 }, geometryIdentity: mode === "flow" ? "aerobeat/saber_capsule_v1" : "aerobeat/glove_obb_v1", configIdentity: equipmentConfigIdentity });
          });
          return { input: { ...input(calibrationId), sourceIdentity: "browser-camera", latestEvidence }, equipmentPoses };
        };
        const states = [runtime.getSnapshot().session.state];
        runtime.configureContent({ packageId: "browser-package", selectedVariant: variant, resolvedEvents: [] });
        states.push(runtime.getSnapshot().session.state);
        runtime.advance({ timestampMs: 0, clock: clock(0, false), input: input("cal-1") });
        runtime.requestStart(0);
        states.push(runtime.getSnapshot().session.state);
        runtime.advance({ timestampMs: 1000, clock: clock(0, false) });
        runtime.advance({ timestampMs: 2000, clock: clock(0, false) });
        runtime.advance({ timestampMs: 3000, clock: clock(0, false) });
        states.push(runtime.getSnapshot().session.state);
        runtime.advance({ timestampMs: 3100, clock: clock(100, true), input: input("cal-1", true, true) });
        states.push(runtime.getSnapshot().session.state);
        runtime.advance({ timestampMs: 3200, clock: clock(100, false), input: input("cal-1", false, true) });
        states.push(runtime.getSnapshot().session.state);
        runtime.advance({ timestampMs: 3300, clock: clock(100, false), input: input("cal-2") });
        states.push(runtime.getSnapshot().session.state);
        const recoverySequence = [runtime.getSnapshot().countdown.value];
        runtime.advance({ timestampMs: 10_000, clock: clock(0, false) });
        recoverySequence.push(runtime.getSnapshot().countdown.value);
        runtime.advance({ timestampMs: 10_999, clock: clock(0, false) });
        recoverySequence.push(runtime.getSnapshot().countdown.value);
        runtime.advance({ timestampMs: 11_000, clock: clock(0, false) });
        recoverySequence.push(runtime.getSnapshot().countdown.value);
        runtime.advance({ timestampMs: 12_000, clock: clock(0, false) });
        recoverySequence.push(runtime.getSnapshot().session.state);
        const flowVariant = { ...variant, variantId: "browser-flow", chartId: "browser-flow-chart", mode: "flow", rulesetId: "flow_colliders_v1", recipeId: null };
        const flowEvent = (eventId, centerTimestampMs, authoredBeat, endTimestampMs) => ({ schema: "aerobeat/resolved_content_event", version: 3, eventId, variantId: flowVariant.variantId, chartId: flowVariant.chartId, centerTimestampMs, ...(endTimestampMs === undefined ? {} : { intervalStartTimestampMs: centerTimestampMs, intervalEndTimestampMs: endTimestampMs }), authoredBeat });
        const flowEvents = [
          flowEvent("browser-bomb", 500, { start: 1, type: "bomb", placement: 11 }),
          flowEvent("browser-obstacle", 600, { start: 1.2, end: 2, type: "obstacle", sourceGeometry:{schema:"aerobeat/obstacle_source_geometry",version:1,coordinateSpace:"beatsaber_v3_obstacle_rect",kind:"v3_rect",x:1,y:1,width:2,height:2},gameplayGeometry:{schema:"aerobeat/obstacle_gameplay_geometry",version:1,coordinateSpace:"aerobeat_top_left_grid",x:1,y:0,width:2,height:2},gridMask:[1,2,5,6] }, 1000),
          flowEvent("browser-arc", 700, { start: 1.4, end: 2.2, type: "arc", startPlacement: 8, endPlacement: 3, startDirection: 0, endDirection: 8 }, 1100),
          flowEvent("browser-burst", 800, { start: 1.6, end: 2.4, type: "burst", placement: 10, tailPlacement: 2, direction: 8, checkpointCount: 3 }, 1200)
        ];
        const flowRuntime = createAeroGameplaySessionCoordinator({ sessionId: "browser-flow" });
        flowRuntime.configureContent({ packageId: "browser-flow-package", selectedVariant: flowVariant, resolvedEvents: flowEvents });
        const beforeMalformedFlow = JSON.stringify(flowRuntime.getSnapshot());
        let malformedFlowRejected = false;
        try { flowRuntime.configureContent({ packageId: "browser-flow-package", selectedVariant: flowVariant, resolvedEvents: [flowEvent("bad-obstacle", 500, { start: 1, end: 2, type: "obstacle", sourceGeometry:{schema:"aerobeat/obstacle_source_geometry",version:1,coordinateSpace:"beatsaber_v2_legacy_obstacle",kind:"v2_type_1",x:1,y:2,width:1,height:3},gameplayGeometry:{schema:"aerobeat/obstacle_gameplay_geometry",version:1,coordinateSpace:"beatsaber_lane_layer",x:1,y:0,width:1,height:3},gridMask:[1,5,9] }, 1000)] }); } catch { malformedFlowRejected = true; }
        const malformedFlowTransactional = beforeMalformedFlow === JSON.stringify(flowRuntime.getSnapshot());
        flowRuntime.advance({ timestampMs: 0, clock: clock(0, false), input: input("flow-cal") });
        flowRuntime.requestStart(0);
        flowRuntime.advance({ timestampMs: 1000, clock: clock(0, false) });
        flowRuntime.advance({ timestampMs: 2000, clock: clock(0, false) });
        flowRuntime.advance({ timestampMs: 3000, clock: clock(0, false) });
        const activeFlowFrame = colliderFrame("flow-cal", 4000);
        flowRuntime.advance({ timestampMs: 4000, clock: clock(1200, true), input: activeFlowFrame.input, equipmentPoses: activeFlowFrame.equipmentPoses });
        const ignoredFlowResults = flowRuntime.getJudgements().map((entry) => [entry.eventId, entry.result]);
        const ignoredBombHazard = flowRuntime.getHazardOutcomes().some((outcome) => outcome.kind === "bomb");
        const profiles = createAeroPrototypeProfileRegistry();
        profiles.select("aero.visual.compact");
        profiles.select("aero.scoring.prototype-wide", { sessionState: "paused_manual" });
        profiles.select("aero.converter.prototype-reach");
        const profileSnapshot = JSON.parse(JSON.stringify(profiles.getSnapshot()));
        // The actual browser-hosted public coordinator consumes the same baked
        // mode shape as the generator helper; no UI or fake runtime is used.
        const mixed = createAeroGameplaySessionCoordinator({ sessionId: "browser-mixed", countdownStepMs: 1 });
        const mixedFlow = { ...variant, variantId: "mixed-flow", chartId: "mixed-flow", mode: "flow", rulesetId: "flow_colliders_v1", recipeId: null };
        const mixedBoxing = { ...variant, variantId: "mixed-boxing", chartId: "mixed-boxing", mode: "boxing", rulesetId: "boxing_collider_v1", recipeId: null };
        mixed.configureAuthoredModePlan({
          plan: { variant: "mixed", initialState: { mode: "flow" }, transitions: [
            { id: "first", sourceCandidateId: "first", sourceCandidateKind: "section", cueTimeMs: 500, cutTimeMs: 1000, authoredBeat: 2, state: { mode: "boxing" } },
            { id: "second", sourceCandidateId: "second", sourceCandidateKind: "drop", cueTimeMs: 1500, cutTimeMs: 2000, authoredBeat: 4, state: { mode: "flow" } }
          ] },
          flowConfiguration: { packageId: "mixed", selectedVariant: mixedFlow, resolvedEvents: [] },
          boxingConfiguration: { packageId: "mixed", selectedVariant: mixedBoxing, resolvedEvents: [] },
          equipmentConfigIdentities: { flow: equipmentConfigIdentity, boxing: equipmentConfigIdentity }
        });
        mixed.advance({ timestampMs: 0, clock: clock(0, false), input: input("mixed-cal") });
        mixed.requestStart(0);
        for (const t of [1, 2, 3]) mixed.advance({ timestampMs: t, clock: clock(0, false) });
        const mixedModes = [];
        for (const [position, mode] of [[500, "flow"], [1000, "boxing"], [2000, "flow"]]) {
          mixed.advance({ timestampMs: position, clock: clock(position, true), ...colliderFrame("mixed-cal", position, mode) });
          mixedModes.push(mixed.getSnapshot().selectedVariant.mode);
        }
        mixed.destroy();
        window.result = { mixedModes, states, recoverySequence, frozen: Object.isFrozen(runtime.getSnapshot()), serializable: JSON.parse(JSON.stringify(runtime.getSnapshot())).session.sessionId, countdownReason: runtime.getSnapshot().countdown.reason, malformedFlowRejected, malformedFlowTransactional, ignoredFlowResults, ignoredBombHazard, visualProfile: profileSnapshot.active.visual.profile.profileId, scoringProfile: profileSnapshot.active.scoring.profile.profileId, regenerationRequired: profileSnapshot.regenerationRequired, bundleHash: profiles.exportProfiles().bundleHash };
      </script>`);
      return;
    }
    const mapping = path.startsWith("/contracts/") ? [contractsRoot, path.slice(11)] : path.startsWith("/gameplay/") ? [gameplayRoot, path.slice(10)] : path.startsWith("/hash/") ? [hashRoot, path.slice(6)] : null;
    if (!mapping) { response.statusCode = 404; response.end(); return; }
    const root = mapping[0];
    const file = resolve(root, mapping[1]);
    if (file !== root && !file.startsWith(`${root}${sep}`)) { response.statusCode = 403; response.end(); return; }
    response.setHeader("content-type", extname(file) === ".js" ? "text/javascript; charset=utf-8" : "application/octet-stream");
    response.end(await readFile(file));
  } catch {
    response.statusCode = 404;
    response.end();
  }
});
await new Promise((resolveReady) => server.listen(0, "127.0.0.1", resolveReady));
const address = server.address();
if (!address || typeof address === "string") throw new Error("Browser server did not bind");
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const consoleNoise = [];
  page.on("console", (message) => { if (message.type() === "warning" || message.type() === "error") consoleNoise.push(`${message.type()}: ${message.text()}`); });
  page.on("pageerror", (error) => consoleNoise.push(`pageerror: ${error.message}`));
  await page.goto(`http://127.0.0.1:${address.port}/`);
  await page.waitForFunction(() => "result" in window);
  const result = await page.evaluate(() => window.result);
  assert.deepEqual(result, { mixedModes: ["flow", "boxing", "flow"], states: ["idle", "calibrating", "countdown", "playing", "paused_tracking", "paused_tracking", "countdown"], recoverySequence: [3, 2, 2, 1, "playing"], frozen: true, serializable: "browser", countdownReason: "tracking_resume", malformedFlowRejected: true, malformedFlowTransactional: true, ignoredFlowResults: [["browser-arc", "ignored"], ["browser-burst", "ignored"]], ignoredBombHazard: true, visualProfile: "aero.visual.compact", scoringProfile: "aero.scoring.prototype-wide", regenerationRequired: true, bundleHash: "sha256:2e21f3ea0037f25b6e4c24032402a7663a098bc6f4cfc5e0ca34409b2e83d4ff" });
  assert.deepEqual(consoleNoise, []);
} finally {
  await browser.close();
  await new Promise((resolveClosed) => server.close(resolveClosed));
}
console.log("Gameplay session browser validation passed.");
