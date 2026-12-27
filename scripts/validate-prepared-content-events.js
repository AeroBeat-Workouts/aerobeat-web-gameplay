// @ts-check
// Preparing a chart in pieces must give exactly the configureContent result, and unsafe data must not be reused.
import assert from "node:assert/strict";
import { createAeroGameplaySessionCoordinator, defaultFlowColliderSettings } from "../src/index.js";

const hash = { schema: "aerobeat/content_hash", version: 1, algorithm: "sha256", value: "a".repeat(64) };
const variant = (id = "v") => ({ variantId: id, chartId: "c", mode: "flow", rulesetId: "flow_colliders_v1", recipeId: null, modifierIds: [], ranked: false, localOnly: true, mapHash: hash, scoreIdentityHash: hash });
const event = (index, extra = {}) => Object.freeze({ schema: "aerobeat/resolved_content_event", version: 3, eventId: `e${index}`, centerTimestampMs: 5000 - index * 200, variantId: "v", chartId: "c",
  authoredBeat: Object.freeze({ type: "note", start: index, hand: index % 2 ? "right" : "left", placement: index % 12, direction: "up", ...extra }) });
const configuration = (resolvedEvents, selectedVariant = variant()) => ({ packageId: "p", selectedVariant, resolvedEvents, flowColliderSettings: defaultFlowColliderSettings });
const create = () => createAeroGameplaySessionCoordinator({ sessionId: "s" });
const prepareAll = (service, content, step = 3) => { let at = 0, calls = 0; while (at < content.resolvedEvents.length) { at = service.prepareContentEvents(content, at, step); calls += 1; } return calls; };
const events = () => Array.from({ length: 10 }, (_, index) => event(index));

// Same result, no session change while preparing, and a second configure reuses the same work.
const plain = create().configureContent(configuration(events()));
const service = create(), before = service.getSnapshot(), ready = configuration(events());
assert.equal(prepareAll(service, ready), 4);
assert.equal(service.getSnapshot(), before);
assert.deepEqual(service.configureContent(ready), plain);
assert.equal(JSON.stringify(service.configureContent({ ...ready, resolvedEvents: ready.resolvedEvents.filter(() => true) }).session.packageId), JSON.stringify("p"));

// A chart prepared only in part still configures in full.
const partial = create(), partly = configuration(events());
partial.prepareContentEvents(partly, 0, 4);
assert.deepEqual(partial.configureContent(partly), plain);

// Data that can still change is never reused.
const loose = { ...event(0), authoredBeat: { type: "note", start: 0, hand: "left", placement: 0, direction: "up" } }, changing = configuration([loose]), mutable = create();
prepareAll(mutable, changing); loose.authoredBeat.hand = "neither";
assert.throws(() => mutable.configureContent(changing), { code: "event_hand_invalid" });

// Prepared events keep every rejection: bad event, duplicate, other variant.
assert.throws(() => prepareAll(create(), configuration([event(0, { hand: "neither" })])), { code: "event_hand_invalid" });
const twice = create(), duplicate = configuration([event(1), event(1)]);
prepareAll(twice, duplicate);
assert.throws(() => twice.configureContent(duplicate), { code: "event_id_duplicate" });
assert.throws(() => service.configureContent({ ...ready, selectedVariant: variant("other") }), { code: "event_variant_mismatch" });
console.log("Prepared content events passed.");
