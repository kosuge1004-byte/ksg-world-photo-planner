import assert from "node:assert/strict";
import test from "node:test";
import { Cartographic } from "cesium";

import {
  loadInteractiveTerrainWindow,
  loadTerrainSectionLookup,
  resetTerrainSectionMemoryForTests,
} from "../../src/cache/tripodTerrainSections.ts";
import { __setGeoidHeightForTesting } from "../../src/cesium/worldTerrain.ts";

const subject = { latitude: 33.8455768, longitude: 132.7655346, height: 150, label: "松山城" };
const input = { subject, lensCenterHeightMeters: 1.6, maxDistanceMeters: 10_000, revision: "test" };
const distances = [8, 1_000, 10_000];

function exactResponse(request, failedBearings = [], invalidBearing) {
  return Response.json({
    version: 1,
    terrainProfileComplete: true,
    requestedBearingCount: request.bearings.length,
    pointCount: request.bearings.length * distances.length,
    profiles: request.bearings.filter((bearing) => !failedBearings.includes(bearing)).map((bearingDegrees) => ({
      bearingDegrees,
      computedAtIso: "2026-12-12T12:00:00Z",
      points: distances.map((distanceMeters, index) => ({
        latitude: subject.latitude,
        longitude: subject.longitude,
        distanceMeters,
        ellipsoidalHeightMeters: bearingDegrees === invalidBearing && index === 1 ? null : 70 + bearingDegrees,
        elevationSource: "DEM5A",
      })),
    })),
    failedBearings: failedBearings.map((bearingDegrees) => ({ bearingDegrees, reason: "no data" })),
  });
}

function mockBatchFetch(t, respond) {
  const originalFetch = globalThis.fetch;
  resetTerrainSectionMemoryForTests();
  t.after(() => {
    globalThis.fetch = originalFetch;
    resetTerrainSectionMemoryForTests();
  });
  globalThis.fetch = async (path, init) => {
    assert.match(String(path), /\/api\/bearing-profile-batch$/);
    return respond(JSON.parse(init.body), init.signal);
  };
}

test("exact terrain sections publish before the full day is available and keep later successes", async (t) => {
  const bearings = Array.from({ length: 70 }, (_, index) => 0.125 + index);
  const failed = [bearings[1], bearings[8]];
  const requests = [];
  let reconnect = false;
  mockBatchFetch(t, (request) => {
    requests.push(request.bearings);
    if (requests.length === 1) return exactResponse(request, failed);
    if (requests.length === 2 && !reconnect) return Response.json({ error: "offline" }, { status: 503 });
    return exactResponse(request);
  });

  const snapshots = [];
  const partial = await loadTerrainSectionLookup({
    ...input, bearings, allowPartial: true, onProgress: (result) => snapshots.push(result),
  });
  assert.deepEqual(requests, [bearings.slice(0, 48), failed, bearings.slice(48)]);
  assert.equal(partial.complete, false);
  assert.equal(snapshots.length, 2);
  assert.equal(snapshots[0].source, "exact");
  assert.ok(snapshots[0].lookup(bearings[0]));
  assert.equal(snapshots[0].lookup(bearings[69]), null, "a published snapshot does not mutate after return");
  assert.ok(partial.lookup(bearings[69]));
  assert.equal(partial.lookup(failed[0]), null);
  assert.equal(partial.lookup(Math.round(bearings[0])), null, "nearby integer bearings are never substituted");

  reconnect = true;
  const complete = await loadTerrainSectionLookup({ ...input, bearings, allowPartial: true });
  assert.deepEqual(requests[3], failed, "retry asks only for the unavailable sectors");
  assert.equal(complete.complete, true);
  assert.ok(complete.lookup(failed[0]));
});

test("a defective profile is rejected and the strict caller requires the missing section", async (t) => {
  const bearings = [28.125, 30.625];
  const requests = [];
  mockBatchFetch(t, (request) => {
    requests.push(request.bearings);
    return exactResponse(request, [], bearings[0]);
  });
  const strict = await loadTerrainSectionLookup({ ...input, bearings });
  assert.equal(strict, null);
  const partial = await loadTerrainSectionLookup({ ...input, bearings, allowPartial: true });
  assert.equal(partial.complete, false);
  assert.equal(partial.lookup(bearings[0]), null);
  assert.ok(partial.lookup(bearings[1]));
  assert.deepEqual(requests, [bearings, [bearings[0]]]);
});

test("compact terrain responses keep the successful fractional section beside a declared failure", async (t) => {
  const bearings = [17.128547, 17.716439];
  mockBatchFetch(t, (request) => Response.json({
    version: 2,
    distancesMeters: distances,
    terrainProfileComplete: true,
    requestedBearingCount: request.bearings.length,
    pointCount: request.bearings.length * distances.length,
    profiles: [{
      bearingDegrees: bearings[0],
      ellipsoidalHeightsMeters: [70, 71, 73],
      elevationSources: ["DEM5A", "DEM5A", "DEM5A"],
      computedAtIso: "2026-12-12T12:00:00Z",
    }],
    failedBearings: [{ bearingDegrees: bearings[1], reason: "no DEM" }],
  }));
  const partial = await loadTerrainSectionLookup({ ...input, bearings, allowPartial: true });
  assert.equal(partial.complete, false);
  assert.deepEqual([...partial.lookup(bearings[0]).ellipsoidalHeightsMeters], [70, 71, 73]);
  assert.equal(partial.lookup(bearings[1]), null);
});

test("a disconnected terrain API keeps existing exact coverage without walking every remaining batch", async (t) => {
  const bearings = Array.from({ length: 100 }, (_, index) => 0.125 + index);
  const requests = [];
  mockBatchFetch(t, (request) => {
    requests.push(request.bearings);
    return requests.length === 1
      ? exactResponse(request)
      : Response.json({ error: "offline" }, { status: 503 });
  });
  await loadTerrainSectionLookup({ ...input, bearings: [bearings[0]] });
  const snapshots = [];
  const partial = await loadTerrainSectionLookup({
    ...input, bearings, allowPartial: true, onProgress: (result) => snapshots.push(result),
  });
  assert.deepEqual(requests.map((batch) => batch.length), [1, 48, 24]);
  assert.equal(snapshots.length, 1);
  assert.equal(partial.complete, false);
  assert.ok(partial.lookup(bearings[0]));
  assert.equal(partial.lookup(bearings.at(-1)), null);
});

test("cancelling the progressive request aborts the fetch and publishes no late coverage", async (t) => {
  const controller = new AbortController();
  let observedAbort = false;
  const started = Promise.withResolvers();
  mockBatchFetch(t, (_request, signal) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => {
      observedAbort = true;
      reject(signal.reason);
    }, { once: true });
    started.resolve();
  }));
  const pending = loadTerrainSectionLookup({
    ...input, bearings: [23.125], allowPartial: true, signal: controller.signal,
    onProgress: () => assert.fail("cancelled requests must not publish"),
  });
  await started.promise;
  controller.abort();
  assert.equal(await pending, null);
  assert.equal(observedAbort, true);
});

test("the bounded device fallback preserves valid point pairs and leaves gaps as NaN", async () => {
  const bearings = [65.125];
  const sample = async (points) => points.map((point, index) => {
    const terrain = Cartographic.fromRadians(point.longitude, point.latitude, index === 10 ? Number.NaN : 90);
    __setGeoidHeightForTesting(terrain, 37);
    return terrain;
  });
  const lookup = await loadInteractiveTerrainWindow(subject, input.maxDistanceMeters, bearings, undefined, sample);
  const section = lookup(bearings[0]);
  assert.ok(Number.isFinite(section.ellipsoidalHeightsMeters[9]));
  assert.ok(Number.isNaN(section.ellipsoidalHeightsMeters[10]));
  assert.ok(Number.isFinite(section.ellipsoidalHeightsMeters[11]));
  assert.equal(lookup(65), null);
  assert.equal(await loadInteractiveTerrainWindow(subject, input.maxDistanceMeters, [1, 2, 3, 4, 5, 6], undefined,
    async () => assert.fail("a device request larger than five bearings is refused")), null);
});
