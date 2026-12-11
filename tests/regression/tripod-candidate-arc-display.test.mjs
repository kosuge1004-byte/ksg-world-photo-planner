import assert from "node:assert/strict";
import test from "node:test";

import { buildDisplayedTripodCandidateArcs } from "../../src/cesium/tripodCandidateArcDisplay.ts";
import { riseSetArcIsolatedPoints, riseSetArcSegments } from "../../src/cesium/tripodCandidateRiseSetArc.ts";
import { alignTripodSearchBaseLines, buildTripodSearchBaseLines } from "../../src/cesium/tripodSearchLine.ts";
import { projectCoordinatesToMapPixel } from "../../src/map/webMercator.ts";

const minute = 60_000;
const subject = { latitude: 33.845, longitude: 132.75, height: 42 };

function point(time, extra = {}) {
  return {
    id: "moon",
    label: "月",
    latitude: 33.85,
    longitude: 132.74 + time / 10_000,
    height: 10,
    distanceMeters: 1_000,
    solutionType: "preliminary",
    timestampMilliseconds: time * minute,
    ...extra,
  };
}

function confirmed(time, extra = {}) {
  return point(time, { solutionType: "aligned", ...extra });
}

function arc(kind, segments) {
  return {
    id: "moon",
    kind,
    riseAt: new Date(0),
    setAt: new Date(20 * minute),
    points: segments.flat(),
    segments,
    model: { subject, maxDistanceMeters: 10_000 },
  };
}

function times(arcs, kind) {
  return arcs.filter((result) => result.kind === kind).flatMap(riseSetArcSegments)
    .map((segment) => segment.map((item) => item.timestampMilliseconds / minute));
}

test("the full calculated DEM track and the isolated current candidate both remain during sparse verification", () => {
  const samples = Array.from({ length: 25 }, (_, index) => point(index * 2));
  const chosen = confirmed(21, { latitude: 33.850002 });
  const result = buildDisplayedTripodCandidateArcs({
    profileArc: arc("terrain", [samples]),
    terrainArc: arc("terrain", [[confirmed(18)]]),
    candidate: chosen,
    timestampMilliseconds: 21 * minute,
  });

  assert.deepEqual(result.find((item) => item.kind === "profile").segments, [samples]);
  assert.deepEqual(times(result, "terrain"), []);
  const [isolated] = result.flatMap(riseSetArcIsolatedPoints);
  assert.deepEqual(result.flatMap(riseSetArcIsolatedPoints), [chosen]);
  const [bearingLine] = alignTripodSearchBaseLines(buildTripodSearchBaseLines(subject, [{
    id: "moon", label: "月", azimuthDegrees: 120, altitudeDegrees: 5,
  }], { moon: true }), [chosen]);
  const pixel = (item) => projectCoordinatesToMapPixel(item, chosen, 18, { width: 430, height: 640 });
  assert.deepEqual(pixel(isolated), pixel(chosen));
  assert.deepEqual(pixel(isolated), pixel(bearingLine.confirmedAnchor));
});

test("the dashed and solid tracks preserve their own coordinates at the same timestamps", () => {
  const profile = [0, 2, 4, 6, 8, 10].map((time) => point(time));
  const refined = [2, 4, 6].map((time) => confirmed(time, { latitude: 33.850004 }));
  const chosen = confirmed(4, { latitude: 33.850006 });
  const result = buildDisplayedTripodCandidateArcs({
    terrainArc: arc("terrain", [refined]),
    profileArc: arc("terrain", [profile]),
    candidate: chosen,
    timestampMilliseconds: 4 * minute,
  });

  assert.deepEqual(result.find((item) => item.kind === "profile").segments, [profile]);
  assert.deepEqual(times(result, "terrain"), [[2, 4, 6]]);
  const [[left, aligned, right]] = result.find((item) => item.kind === "terrain").segments;
  assert.equal(left.latitude, refined[0].latitude);
  assert.equal(right.latitude, refined.at(-1).latitude);
  assert.equal(aligned.latitude, chosen.latitude);
  assert.equal(aligned.longitude, chosen.longitude);
  assert.notEqual(aligned.latitude, profile[2].latitude);
  assert.deepEqual(result.flatMap(riseSetArcIsolatedPoints), []);
});

test("identical full overlap still emits every dashed and solid edge and hides the third guide", () => {
  const sampleTimes = [0, 2, 4, 6];
  const profile = sampleTimes.map((time) => point(time));
  const refined = sampleTimes.map((time) => confirmed(time));
  const result = buildDisplayedTripodCandidateArcs({
    guideArc: arc("flat", [profile]),
    profileArc: arc("terrain", [profile]),
    terrainArc: arc("terrain", [refined]),
    candidate: refined[1],
    timestampMilliseconds: 2 * minute,
  });

  assert.deepEqual(times(result, "profile"), [sampleTimes]);
  assert.deepEqual(times(result, "terrain"), [sampleTimes]);
  assert.deepEqual(times(result, "flat"), []);
  assert.deepEqual(result.flatMap(riseSetArcIsolatedPoints), []);
});

test("a measured interruption stays open and an exact off-branch candidate is shown once as a red point", () => {
  const chosen = confirmed(4, { latitude: 33.852 });
  const result = buildDisplayedTripodCandidateArcs({
    profileArc: arc("terrain", [[point(0), point(2)], [point(6), point(8)]]),
    terrainArc: arc("terrain", [[chosen]]),
    guideArc: arc("flat", [[0, 2, 4, 6, 8].map((time) => point(time))]),
    profileCoveredTimes: new Set([0, 2, 4, 6, 8].map((time) => time * minute)),
    candidate: chosen,
    timestampMilliseconds: 4 * minute,
  });

  assert.deepEqual(times(result, "profile"), [[0, 2], [6, 8]]);
  assert.deepEqual(times(result, "flat"), []);
  assert.deepEqual(result.flatMap(riseSetArcIsolatedPoints), [chosen]);
});

test("the guide is retained outside a partial DEM interval, including beyond its short confirmed piece", () => {
  const profileTimes = [4, 6, 8];
  const result = buildDisplayedTripodCandidateArcs({
    profileArc: arc("terrain", [profileTimes.map((time) => point(time))]),
    terrainArc: arc("terrain", [[confirmed(4), confirmed(6)]]),
    guideArc: arc("flat", [[0, 2, 4, 6, 8, 10, 12].map((time) => point(time))]),
    profileCoveredTimes: new Set(profileTimes.map((time) => time * minute)),
    candidate: confirmed(6),
    timestampMilliseconds: 6 * minute,
  });

  assert.deepEqual(times(result, "terrain"), [[4, 6]]);
  assert.deepEqual(times(result, "profile"), [[4, 6, 8]]);
  assert.deepEqual(times(result, "flat"), [[0, 2], [10, 12]]);
  assert.deepEqual(result.flatMap(riseSetArcIsolatedPoints), []);
});

test("an exact candidate on a dashed-only vertex remains a single separate red point", () => {
  const chosen = confirmed(2);
  const result = buildDisplayedTripodCandidateArcs({
    profileArc: arc("terrain", [[point(0), point(2), point(4)]]),
    terrainArc: arc("terrain", [[chosen]]),
    candidate: chosen,
    timestampMilliseconds: 2 * minute,
  });

  assert.deepEqual(times(result, "profile"), [[0, 2, 4]]);
  assert.deepEqual(times(result, "terrain"), []);
  assert.deepEqual(result.flatMap(riseSetArcIsolatedPoints), [chosen]);
});

test("synthetic search-radius points never become profile or guide vertices", () => {
  const synthetic = point(2, { distanceMeters: 10_000 });
  const result = buildDisplayedTripodCandidateArcs({
    profileArc: arc("terrain", [[point(0), synthetic, point(4), point(6)]]),
    guideArc: arc("flat", [[point(0), synthetic, point(4), point(6)]]),
    profileCoveredTimes: new Set([0, 2, 4, 6].map((time) => time * minute)),
    timestampMilliseconds: 2 * minute,
  });

  assert.deepEqual(times(result, "profile"), [[4, 6]]);
  assert.deepEqual(times(result, "flat"), []);
  assert.deepEqual(result.flatMap(riseSetArcIsolatedPoints), [point(0)]);
});

test("a theoretical guide survives a foreground fix when DEM sections are still absent", () => {
  const chosen = confirmed(2, { longitude: 132.75 });
  const result = buildDisplayedTripodCandidateArcs({
    guideArc: arc("flat", [[point(0), point(2), point(4), point(6)]]),
    candidate: chosen,
    timestampMilliseconds: 2 * minute,
  });

  assert.deepEqual(times(result, "flat"), [[0, 2, 4, 6]]);
  assert.deepEqual(times(result, "terrain"), []);
  assert.deepEqual(result.flatMap(riseSetArcIsolatedPoints), [chosen]);
  assert.deepEqual(buildDisplayedTripodCandidateArcs({ timestampMilliseconds: 0 }), []);
});

test("a restored solid track can coexist with a guide while DEM sections are absent", () => {
  const sampleTimes = [0, 2, 4, 6];
  const refined = sampleTimes.map((time) => confirmed(time));
  const result = buildDisplayedTripodCandidateArcs({
    guideArc: arc("flat", [sampleTimes.map((time) => point(time))]),
    terrainArc: arc("terrain", [refined]),
    candidate: refined[1],
    timestampMilliseconds: 2 * minute,
  });

  assert.deepEqual(times(result, "flat"), [sampleTimes]);
  assert.deepEqual(times(result, "terrain"), [sampleTimes]);
  assert.deepEqual(result.flatMap(riseSetArcIsolatedPoints), []);
});
