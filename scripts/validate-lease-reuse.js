// @ts-check
// aerobeat-web-assembly-cg4q6: an unchanged frozen lease is copied once; a record that can still change is copied every time.
import assert from "node:assert/strict";
import { createAeroGameplaySessionCoordinator } from "../src/index.js";

const coordinator = createAeroGameplaySessionCoordinator({ sessionId: "lease-reuse", instanceId: "game-a" });
const record = (/** @type {object} */ change = {}) => ({ schema: "aerobeat/media_lease_snapshot", version: 1, ownerInstanceId: "game-a", generation: 1, state: "owned", resources: ["camera", "audio"], ...change });
const lease = (/** @type {any} */ value) => { coordinator.setLeaseSnapshot(value); return coordinator.getSnapshot().lease; };

const frozen = Object.freeze(record({ resources: Object.freeze(["camera", "audio"]) }));
const first = lease(frozen);
assert.deepEqual(first, frozen);
assert.equal(lease(frozen), first, "the same frozen record is not copied again");
const next = Object.freeze({ ...frozen, generation: 2 });
assert.equal(lease(next).generation, 2, "a new record is read");

const open = record({ generation: 3 });
lease(open); open.generation = 4;
assert.equal(lease(open).generation, 4, "an unfrozen record is read again");
const openList = Object.freeze(record({ generation: 5, resources: ["audio"] }));
lease(openList); openList.resources.push("camera");
assert.deepEqual(lease(openList).resources, ["audio", "camera"], "a frozen record with an open list is read again");
assert.throws(() => lease(Object.freeze({ ...frozen, state: "nope" })), /public contract/);
console.log("Lease reuse passed.");
