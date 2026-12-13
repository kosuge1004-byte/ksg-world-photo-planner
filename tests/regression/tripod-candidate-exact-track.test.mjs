import assert from "node:assert/strict";
import test from "node:test";
import { EntityCollection, Math as CesiumMath } from "cesium";
import { readFile } from "node:fs/promises";

import { buildDisplayedExactTripodTrack } from "../../src/cesium/tripodCandidateArcDisplay.ts";
import { clearTripodCandidateEntities, updateTripodCandidateEntities } from "../../src/cesium/tripodCandidateEntities.ts";
import { buildExactTripodTrackArc, prioritizedExactTripodTrackTimes } from "../../src/cesium/tripodCandidateExactTrack.ts";
import { riseSetArcIsolatedPoints, riseSetArcSegments } from "../../src/cesium/tripodCandidateRiseSetArc.ts";
import {
  buildCelestialBackwardRay,
  rayCartographicAtDistance,
  sightlineDistanceToEllipsoidalHeightMeters,
} from "../../src/cesium/tripodCandidates.ts";
import { calculateKarneyDestinationPoint, calculateKarneyLineMetrics } from "../../src/geodesy/karneyGeodesic.ts";
import { withLensCenterHeight } from "../../src/types/points.ts";

const minute = 60_000;
const baseTime = Date.parse("2027-01-01T01:46:00+09:00");
const timeAt = (elapsedMinutes) => baseTime + elapsedMinutes * minute;
const subject = {
  latitude: 33.8455768, longitude: 132.7655346,
  height: 159, ellipsoidalHeightMeters: 159, orthometricHeightMeters: 125.4, geoidHeightMeters: 33.6,
  label: "松山城",
};
const lensCenterHeightMeters = 1.6;
const observer = withLensCenterHeight(subject, lensCenterHeightMeters);

function sample(timestampMilliseconds, azimuthDegrees = 109.8, rayAltitudeDegrees = 6) {
  return { timestampMilliseconds, azimuthDegrees, rayAltitudeDegrees };
}

function timeline(samples, maxDistanceMeters = 10_000) {
  return {
    id: "moon",
    riseAt: new Date(samples[0].timestampMilliseconds - 5 * minute),
    setAt: new Date(samples.at(-1).timestampMilliseconds + 5 * minute),
    model: {
      subject, observer, lensCenterHeightMeters, maxDistanceMeters,
      calculationMode: "standard",
      samples,
    },
  };
}

function candidate(distanceMeters = 1_000, offset = 0, extra = {}) {
  return {
    ...calculateKarneyDestinationPoint(subject, 289.8 + offset, distanceMeters),
    id: "moon", label: "月", height: 52, distanceMeters, solutionType: "aligned",
    ...extra,
  };
}

function segmentTimes(arc) {
  return riseSetArcSegments(arc).map((segment) => segment.map((point) => point.timestampMilliseconds));
}

test("the exact focus is first without replacing adjacent canonical samples or scheduling horizon trace", () => {
  const visible = [0, 2, 4, 6].map((time) => sample(timeAt(time)));
  const arcTimeline = timeline([sample(timeAt(-2), 109.8, Number.NaN), ...visible]);

  assert.deepEqual(prioritizedExactTripodTrackTimes(arcTimeline, timeAt(1)), [1, 0, 2, 4, 6].map(timeAt));
  assert.deepEqual(prioritizedExactTripodTrackTimes(arcTimeline, timeAt(-2)), [0, 2, 4, 6].map(timeAt));
  assert.deepEqual(prioritizedExactTripodTrackTimes(arcTimeline, timeAt(20)), [6, 4, 2, 0].map(timeAt));
  assert.deepEqual(prioritizedExactTripodTrackTimes(arcTimeline, Number.NaN), [0, 2, 4, 6].map(timeAt));
});

test("progressive coverage draws the existing foreground point and then just the verified neighboring interval", () => {
  const arcTimeline = timeline([0, 2, 4, 6, 8].map((time) => sample(timeAt(time))));
  const focused = candidate(1_000, 0.01);
  const results = new Map([[timeAt(1), focused]]);
  const first = buildExactTripodTrackArc(arcTimeline, results);
  assert.equal(first.kind, "terrain");
  assert.deepEqual(riseSetArcSegments(first), []);
  assert.deepEqual(riseSetArcIsolatedPoints(first), [{ ...focused, timestampMilliseconds: timeAt(1) }]);

  results.set(timeAt(0), candidate());
  results.set(timeAt(2), candidate(1_000, 0.02));
  results.set(timeAt(6), candidate(985));
  const partial = buildExactTripodTrackArc(arcTimeline, results);
  assert.deepEqual(segmentTimes(partial), [[0, 1, 2].map(timeAt)]);
  assert.deepEqual(riseSetArcIsolatedPoints(partial).map((point) => point.timestampMilliseconds), [timeAt(6)]);
  assert.deepEqual(partial.points[1], { ...focused, timestampMilliseconds: timeAt(1) });
});

test("display uses the foreground coordinate, preserves real gaps and excludes cached approximations", () => {
  const arcTimeline = timeline([0, 2, 4].map((time) => sample(timeAt(time))));
  const results = new Map([[timeAt(0), candidate(990)], [timeAt(1), null], [timeAt(2), candidate(995)]]);
  const stored = buildExactTripodTrackArc(arcTimeline, results);
  assert.equal(buildDisplayedExactTripodTrack(arcTimeline, { ...stored, kind: "profile" }, undefined, undefined, timeAt(0)), null);
  const foreground = candidate(1_002);
  const rendered = buildDisplayedExactTripodTrack(arcTimeline, stored, results, foreground, timeAt(0));
  assert.deepEqual(segmentTimes(rendered), []);
  assert.deepEqual(riseSetArcIsolatedPoints(rendered)[0], { ...foreground, timestampMilliseconds: timeAt(0) });
});

test("a tripod-only tap retains the exact segments and existing 3D ground line while the foreground refreshes", () => {
  const arcTimeline = timeline([0, 2, 4].map((time) => sample(timeAt(time))));
  const results = new Map([0, 2, 4].map((time) => [timeAt(time), candidate(1_000, 0.02 * time)]));
  const stored = buildExactTripodTrackArc(arcTimeline, results);
  const current = results.get(timeAt(2));
  const afterTap = candidate(1_700, 0.04);
  const before = buildDisplayedExactTripodTrack(arcTimeline, stored, results, current, timeAt(2));
  const during = buildDisplayedExactTripodTrack(arcTimeline, stored, results, undefined, timeAt(2));
  const after = buildDisplayedExactTripodTrack(arcTimeline, stored, results, afterTap, timeAt(2));
  const geometry = (arc) => riseSetArcSegments(arc).map((segment) => segment.map((point) =>
    [point.timestampMilliseconds, point.latitude, point.longitude, point.height]));
  assert.deepEqual(geometry(during), geometry(before));
  assert.deepEqual(geometry(after), geometry(before));
  assert.deepEqual(riseSetArcIsolatedPoints(after), [{ ...afterTap, timestampMilliseconds: timeAt(2) }]);

  const viewer = {
    entities: new EntityCollection(),
    isDestroyed: () => false,
    scene: { requestRender() {} },
  };
  const line = () => viewer.entities.values.find((entity) => entity.polyline);
  updateTripodCandidateEntities(viewer, [current], [before]);
  const existingLine = line();
  assert.ok(existingLine);
  updateTripodCandidateEntities(viewer, [], [during]);
  assert.equal(line(), existingLine);
  updateTripodCandidateEntities(viewer, [afterTap], [after]);
  assert.equal(line(), existingLine);
  clearTripodCandidateEntities(viewer);
  assert.equal(line(), undefined);
});

test("both map taps leave the track's observer, weather inputs and in-flight request identity independent of the tripod", async () => {
  const app = await readFile(new URL("../../src/App.tsx", import.meta.url), "utf8");
  const block = (start, end) => {
    const result = app.slice(app.indexOf(start), app.indexOf(end));
    assert.ok(result.length > 0, start);
    return result;
  };
  const trackInputs = block("const resolveTripodCandidateRefractionWeather", "const terrainArcProjectContextKey");
  const background = block("if (!terrainArcRequest || !terrainArcProjectContextKey || terrainArcTimelines.length", "const terrainArcSnapshot");
  assert.match(trackInputs, /context = await resolve\(subjectPoint, controller.signal\)/);
  assert.match(trackInputs, /refractionWeather: terrainArcRefractionWeather/);
  assert.doesNotMatch(trackInputs, /\btripodPoint\b|\bpreviewRefractionWeather\b|initialDirectionObserver/);
  assert.doesNotMatch(background, /\btripodPoint\b|\bpreviewRefractionWeather\b|initialDirectionObserver|resolved\.set\(foreground\.timestamp/);
  assert.match(app, /onTap=\{\(coordinates\) => \{[^}]+void placeTripodFromMapTap\(coordinates\)/);
  assert.match(app, /void placeTripodFromMapTapRef\.current\?\.\([\s\S]*?ScreenSpaceEventType\.LEFT_CLICK/);
  assert.match(app, /anchors\?\.contextKey === terrainArcProjectContextKey && anchors\.timestamp === trackFocusTime/);
});

test("a missing sample, explicit no-solution, and an invalid horizon sample each break a track", () => {
  const arcTimeline = timeline([
    ...[0, 2, 4, 6, 8, 10, 12, 14].map((time) => sample(timeAt(time))),
    sample(timeAt(16), 109.8, Number.NaN),
    sample(timeAt(18)),
  ]);
  const results = new Map([
    ...[0, 2, 6, 8, 12, 14, 16, 18].map((time) => [timeAt(time), candidate(1_000, 0.001 * time)]),
    [timeAt(10), null],
  ]);
  const arc = buildExactTripodTrackArc(arcTimeline, results);

  assert.deepEqual(segmentTimes(arc), [[0, 2], [6, 8], [12, 14]].map((times) => times.map(timeAt)));
  assert.deepEqual(riseSetArcIsolatedPoints(arc).map((point) => point.timestampMilliseconds), [timeAt(18)]);
  assert.ok(!arc.points.some((point) => point.timestampMilliseconds === timeAt(16)));
});

test("a confirmed no-solution at the selected extra minute cuts the otherwise adjacent canonical vertices", () => {
  const arcTimeline = timeline([sample(timeAt(0)), sample(timeAt(2))]);
  const arc = buildExactTripodTrackArc(arcTimeline, new Map([
    [timeAt(0), candidate()],
    [timeAt(1), null],
    [timeAt(2), candidate(1_000, 0.02)],
  ]));

  assert.deepEqual(segmentTimes(arc), []);
  assert.deepEqual(riseSetArcIsolatedPoints(arc).map((point) => point.timestampMilliseconds), [0, 2].map(timeAt));
});

test("chronological vertices connect across midnight but a longer gap never connects", () => {
  const beforeMidnight = Date.parse("2026-12-31T23:59:00+09:00");
  const afterMidnight = beforeMidnight + 2 * minute;
  const later = afterMidnight + 4 * minute;
  const arcTimeline = timeline([beforeMidnight, afterMidnight, later].map((time) => sample(time)));
  const arc = buildExactTripodTrackArc(arcTimeline, new Map([
    [later, candidate(1_000, 0.04)],
    [afterMidnight, candidate(1_000, 0.02)],
    [beforeMidnight, candidate()],
  ]));

  assert.deepEqual(segmentTimes(arc), [[beforeMidnight, afterMidnight]]);
  assert.equal(riseSetArcIsolatedPoints(arc)[0].timestampMilliseconds, later);
});

test("a jump to a different branch preserves genuine runs and refuses the artificial connector", () => {
  const samples = [0, 2, 4, 6].map((time) => sample(timeAt(time), 109.8 + time / 10));
  const arcTimeline = timeline(samples);
  const points = [candidate(1_000), candidate(1_004, 0.2), candidate(1_550, 0.4), candidate(1_560, 0.6)];
  const arc = buildExactTripodTrackArc(arcTimeline, new Map(
    samples.map((step, index) => [step.timestampMilliseconds, points[index]]),
  ));

  assert.deepEqual(segmentTimes(arc), [[0, 2], [4, 6]].map((times) => times.map(timeAt)));
  assert.deepEqual(arc.points.map(({ timestampMilliseconds, ...point }) => point), points);
});

test("long expected near-horizon movement can remain a connected branch without inventing vertices", () => {
  const samples = [sample(timeAt(0), 109.8, 1), sample(timeAt(2), 109.9, 1.2)];
  const arcTimeline = timeline(samples, 50_000);
  const height = 52;
  const points = samples.map((step) => {
    const ray = buildCelestialBackwardRay(subject, step.azimuthDegrees, step.rayAltitudeDegrees, observer);
    const crossing = rayCartographicAtDistance(ray, sightlineDistanceToEllipsoidalHeightMeters(ray, height + lensCenterHeightMeters));
    const point = candidate(1, 0, {
      latitude: CesiumMath.toDegrees(crossing.latitude), longitude: CesiumMath.toDegrees(crossing.longitude), height,
    });
    return { ...point, distanceMeters: calculateKarneyLineMetrics(subject, point).distanceMeters };
  });
  assert.ok(calculateKarneyLineMetrics(points[0], points[1]).distanceMeters > 300);
  const arc = buildExactTripodTrackArc(arcTimeline, new Map(
    samples.map((step, index) => [step.timestampMilliseconds, points[index]]),
  ));

  assert.deepEqual(segmentTimes(arc), [[timeAt(0), timeAt(2)]]);
  assert.deepEqual(arc.points.map(({ timestampMilliseconds, ...point }) => point), points);
});

test("approximate, non-finite, wrong body, out-of-range and out-of-pass points stay out of the exact track", () => {
  const arcTimeline = timeline([0, 2, 4, 6, 8].map((time) => sample(timeAt(time))));
  const apparent = new Map([
    [timeAt(0), candidate(1_000, 0, { solutionType: "preliminary" })],
    [timeAt(2), candidate(1_000, 0, { solutionType: "direction-only" })],
    [timeAt(4), candidate(1_000, 0, { height: Infinity })],
    [timeAt(6), candidate(1_000, 0, { id: "sun" })],
    [timeAt(8), candidate(10_001)],
    [timeAt(60), candidate()],
  ]);

  assert.equal(buildExactTripodTrackArc(arcTimeline, apparent), null);
});
