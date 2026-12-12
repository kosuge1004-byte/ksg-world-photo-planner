import assert from "node:assert/strict";
import test from "node:test";
import { Cartographic, Math as CesiumMath } from "cesium";

import { computeApparentElevation } from "../../src/apparent/apparentElevation.ts";
import { calculateCelestialHorizontalCoordinates } from "../../src/cesium/celestial.ts";
import {
  buildCelestialBackwardRay,
  calculateTripodCandidates,
  calculateTripodTrackPoint,
  getLastCoarseScanSamples,
  getLastTripodPhysicsAudits,
  getLastTripodSearchDiagnostics,
  rayCartographicAtDistance,
  TerrainDataUnavailableError,
} from "../../src/cesium/tripodCandidates.ts";
import { __setGeoidHeightForTesting } from "../../src/cesium/worldTerrain.ts";
import { calculateKarneyLineMetrics } from "../../src/geodesy/karneyGeodesic.ts";
import { withLensCenterHeight } from "../../src/types/points.ts";

const subject = {
  latitude: 35.3606,
  longitude: 138.7274,
  height: 1_000,
  ellipsoidalHeightMeters: 1_000,
  orthometricHeightMeters: 960.5,
  geoidHeightMeters: 39.5,
  label: "被写体",
};
const cameraSettings = { focalLengthMm: 81, lensCenterHeightMeters: 1.6 };
const weather = {
  requestedMode: "auto",
  effectiveMode: "weather",
  source: "climatology",
  samples: [],
  climatologyByMonthHour: {
    "8-9": { temperatureCelsius: 23, relativeHumidityPercent: 60, surfacePressureHpa: 1012 },
  },
};
const baseInput = {
  subject,
  id: "sun",
  label: "太陽",
  cameraSettings,
  date: new Date("2026-08-20T09:00:00.000Z"),
  calculationMode: "pro",
  previewAspectRatio: 2,
  distanceRange: { minMeters: 100, maxMeters: 1_000 },
  initialDirectionObserver: withLensCenterHeight({
    latitude: 35.3609,
    longitude: 138.7265,
    height: 875,
    orthometricHeightMeters: 835.5,
    geoidHeightMeters: 39.5,
    label: "三脚",
  }, cameraSettings.lensCenterHeightMeters),
  refractionWeather: weather,
  refractionWeatherResolver: async () => weather,
};

function mockGeography(t) {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.includes("/api/gsi-geoid")) return Response.json({ geoidHeightMeters: 39.5, cache: "hit" });
    assert.match(url, /\/api\/osm-site-context$/);
    const points = JSON.parse(init.body).points;
    return Response.json({ contexts: points.map(() => ({
      walkingAccessible: true,
      onMappedWay: false,
      restrictedAccess: false,
      onMotorRoad: false,
      onWaterSurface: false,
      waterSurfaceKind: "none",
      nearbyLandmarks: [],
      nearbyBuildings: [],
      nearbyStructures: [],
    })) });
  };
}

function modeledTerrain() {
  const { id, date, initialDirectionObserver, calculationMode, refractionWeather } = baseInput;
  const horizontal = calculateCelestialHorizontalCoordinates(id, date, initialDirectionObserver, calculationMode, refractionWeather);
  const groundSight = computeApparentElevation(initialDirectionObserver, subject, calculationMode);
  const rayAltitude = horizontal.altitudeDegrees - (groundSight.apparentAltitudeDegrees - groundSight.geometricAltitudeDegrees);
  const ray = buildCelestialBackwardRay(subject, horizontal.azimuthDegrees, rayAltitude, initialDirectionObserver);
  assert.ok(ray);
  const sample = async (points) => points.map((point) => {
    const coordinate = { latitude: CesiumMath.toDegrees(point.latitude), longitude: CesiumMath.toDegrees(point.longitude), height: 0 };
    const distance = calculateKarneyLineMetrics(subject, coordinate).distanceMeters;
    const rayPoint = rayCartographicAtDistance(ray, distance);
    const elevation = rayPoint.height - cameraSettings.lensCenterHeightMeters - (distance - 300) * (distance - 700) / 10_000;
    const result = Cartographic.fromRadians(point.longitude, point.latitude, elevation);
    __setGeoidHeightForTesting(result, 39.5);
    return result;
  });
  return { sample, horizontal };
}

test("the background sample uses the foreground solver, observer, weather and farthest crossing without replacing foreground diagnostics", async (t) => {
  mockGeography(t);
  const { sample, horizontal } = modeledTerrain();
  const { id, label, date, calculationMode, previewAspectRatio, distanceRange,
    refractionWeather, refractionWeatherResolver, initialDirectionObserver } = baseInput;
  const point = { id, label, ...horizontal, inFront: true, xPercent: 50, yPercent: 50, visibleInFrame: false };
  const [selected] = await calculateTripodCandidates(subject, [point], cameraSettings, date, calculationMode, sample,
    undefined, previewAspectRatio, distanceRange, undefined, refractionWeather, undefined, refractionWeatherResolver,
    false, initialDirectionObserver);
  assert.equal(selected?.solutionType, "aligned");
  assert.equal(selected.intersectionCount, 2);
  assert.ok(Math.abs(selected.distanceMeters - 700) < 6);
  const foregroundDiagnostics = structuredClone(getLastTripodSearchDiagnostics());
  const foregroundPhysics = structuredClone(getLastTripodPhysicsAudits());
  const foregroundCoarseSamples = structuredClone(getLastCoarseScanSamples());
  assert.equal(foregroundPhysics.length, 1);

  const vertex = await calculateTripodTrackPoint(baseInput, sample);
  assert.deepEqual(vertex, selected);
  assert.deepEqual(getLastTripodSearchDiagnostics(), foregroundDiagnostics);
  assert.deepEqual(getLastTripodPhysicsAudits(), foregroundPhysics);
  assert.deepEqual(getLastCoarseScanSamples(), foregroundCoarseSamples);
});

test("a real empty result is distinct from unknown DEM coverage and cancellation", async () => {
  const flat = (height) => async (points) => points.map((point) =>
    Cartographic.fromRadians(point.longitude, point.latitude, height));
  assert.equal(await calculateTripodTrackPoint(baseInput, flat(5_000)), null);
  await assert.rejects(calculateTripodTrackPoint(baseInput, flat(Number.NaN)), TerrainDataUnavailableError);
  await assert.rejects(calculateTripodTrackPoint(baseInput, async () => []), TerrainDataUnavailableError);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(calculateTripodTrackPoint({ ...baseInput, signal: controller.signal },
    async () => assert.fail("aborted track request started reading terrain")), { name: "AbortError" });
});
