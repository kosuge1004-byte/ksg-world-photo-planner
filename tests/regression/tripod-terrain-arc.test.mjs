import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Color, EntityCollection } from "cesium";

import {
  buildRiseSetArcTimeline,
  buildTripodCandidateRiseSetArc,
  prioritizedRiseSetCandidateBodyIds,
  resolveTripodCandidateArcReferenceGroundHeights,
  riseSetArcIsolatedPoints,
  riseSetArcSegments,
} from "../../src/cesium/tripodCandidateRiseSetArc.ts";
import {
  alignTerrainArcToExactCandidate,
  buildTerrainRiseSetArc,
  confirmTerrainRiseSetArc,
  farthestTripodCandidatesByBody,
  requiredTerrainBearings,
  selectTripodCandidateRiseSetArc,
  terrainIntersectionForSample,
  terrainArcWindow,
  terrainSectionBearing,
} from "../../src/cesium/tripodCandidateTerrainArc.ts";
import { updateTripodCandidateEntities } from "../../src/cesium/tripodCandidateEntities.ts";
import { __setGeoidHeightForTesting } from "../../src/cesium/worldTerrain.ts";
import {
  buildCelestialBackwardRay,
  rayCartographicAtDistance,
} from "../../src/cesium/tripodCandidates.ts";
import { calculateKarneyLineMetrics } from "../../src/geodesy/karneyGeodesic.ts";
import { fetchStaticPrecomputedTerrainProfile } from "../../src/cache/bearingProfileBatchClient.ts";
import {
  loadInteractiveTerrainWindow,
  loadTerrainSectionLookup,
  resetTerrainSectionMemoryForTests,
  terrainSectionSourcesFor,
} from "../../src/cache/tripodTerrainSections.ts";
import { PRECOMPUTED_BEARING_PROFILE_TARGETS } from "../../src/data/precomputedBearingProfileTargets.ts";
import { localDemExactBearingBatchLimit } from "../../server/localDemProfileLimits.ts";

const LENS = 1.5;
const MAX = 10_000;
const GROUND = 55;
// 地表（楕円体高55m）から約330m上の塔の先端。
const subject = {
  latitude: 35.6586, longitude: 139.7454, height: 388,
  ellipsoidalHeightMeters: 388, orthometricHeightMeters: 351, geoidHeightMeters: 37, label: "塔",
};
const day = {
  id: "sun",
  subject,
  dayStart: new Date("2026-10-07T15:00:00.000Z"), // 2026-10-08 00:00 JST
  dayEnd: new Date("2026-10-08T15:00:00.000Z"),
  lensCenterHeightMeters: LENS,
  calculationMode: "standard",
  maxDistanceMeters: MAX,
};

// 地表距離8m〜10.5kmを25m刻みで並べた断面（実データは30m以内の刻み）。
const DISTANCES = Array.from({ length: 421 }, (_, index) => 8 + index * 25);
const section = (heightAt) => ({
  distancesMeters: DISTANCES,
  ellipsoidalHeightsMeters: DISTANCES.map((distance) => heightAt(distance)),
});
const groundDistance = (point) =>
  calculateKarneyLineMetrics({ ...subject, height: 0 }, { ...point, height: 0, label: "" }).distanceMeters;

test("rise/set terrain lines prioritize the displayed body and then process one body at a time", () => {
  assert.deepEqual(prioritizedRiseSetCandidateBodyIds("moon"), ["moon", "sun", "milkyWay"]);
  assert.deepEqual(prioritizedRiseSetCandidateBodyIds("milkyWay"), ["milkyWay", "sun", "moon"]);
  assert.deepEqual(prioritizedRiseSetCandidateBodyIds(null), []);
});

test("guide-line ground references never confuse geoid separation with ellipsoidal ground height", () => {
  const roof = {
    ...subject,
    subjectSurfaceTarget: "structure-roof",
    structureHeightMeters: 333,
  };
  assert.deepEqual(resolveTripodCandidateArcReferenceGroundHeights({
    subject: roof,
    resolvedSubjectGroundEllipsoidalHeightMeters: null,
    tripod: null,
  }), [55]);
  assert.equal(
    resolveTripodCandidateArcReferenceGroundHeights({
      subject: roof,
      resolvedSubjectGroundEllipsoidalHeightMeters: null,
      tripod: null,
    }).includes(subject.geoidHeightMeters),
    false,
    "geoid separation N is not a ground-height candidate"
  );
  assert.deepEqual(resolveTripodCandidateArcReferenceGroundHeights({
    subject: { ...subject, subjectSurfaceTarget: "terrain" },
    resolvedSubjectGroundEllipsoidalHeightMeters: null,
    tripod: null,
  }), [388]);
  assert.deepEqual(resolveTripodCandidateArcReferenceGroundHeights({
    subject,
    resolvedSubjectGroundEllipsoidalHeightMeters: null,
    tripod: null,
  }), [], "legacy point with unknown surface is not guessed");

  // この実データ相当条件では、誤ってN=37mを地表高に使うと、正しい55mに対して
  // 線の頂点が平均約59m・最大約484m動く。単なる表示上の丸め誤差ではない。
  const correct = buildTripodCandidateRiseSetArc({
    ...day,
    referenceGroundEllipsoidalHeightMeters: [55],
  });
  const wrongDatum = buildTripodCandidateRiseSetArc({
    ...day,
    referenceGroundEllipsoidalHeightMeters: [subject.geoidHeightMeters],
  });
  const wrongByTime = new Map(wrongDatum.points.map((point) => [point.timestampMilliseconds, point]));
  const displacements = correct.points.flatMap((point) => {
    const wrong = wrongByTime.get(point.timestampMilliseconds);
    return wrong ? [Math.abs(point.distanceMeters - wrong.distanceMeters)] : [];
  });
  assert.ok(displacements.length > 0);
  assert.ok(Math.max(...displacements) > 400, "datum confusion must remain reproducible by regression test");
});

test("the selected exact candidate is the single displayed point and lies on the terrain line", async () => {
  const app = await readFile(new URL("../../src/App.tsx", import.meta.url), "utf8");
  const display = await readFile(new URL("../../src/cesium/tripodCandidateArcDisplay.ts", import.meta.url), "utf8");
  assert.match(app, /const candidate = displayedTripodCandidates\.find\(\(item\) => item\.id === id && item\.solutionType === "aligned"\)\s*\?\? retained\.find\(\(item\) => item\.id === id\);[\s\S]*?buildDisplayedExactTripodTrack\(timeline, arc, resolved, candidate, trackFocusTime\)/);
  assert.match(display, /points\.set\(timestamp, candidate\);\s*const exactArc = timeline && buildExactTripodTrackArc\(timeline, points\)/);
  assert.match(app, /farthestTripodCandidatesByBody\(tripodCandidates\.filter/);
  const candidates = farthestTripodCandidatesByBody([
    { id: "moon", label: "月", latitude: 35, longitude: 136, height: 10, distanceMeters: 100 },
    { id: "moon", label: "月", latitude: 35.1, longitude: 136.1, height: 20, distanceMeters: 300 },
  ]);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].distanceMeters, 300);
  const timeline = buildRiseSetArcTimeline({ ...day, sampleMinutes: 2 });
  const terrain = await buildTerrainRiseSetArc(timeline, () => section(() => GROUND), { yieldEverySamples: 0 });
  const target = terrain.points[Math.floor(terrain.points.length / 2)];
  const exact = {
    ...target,
    solutionType: "aligned",
    latitude: target.latitude + 0.000001,
    longitude: target.longitude - 0.000001,
  };
  const aligned = alignTerrainArcToExactCandidate(terrain, exact, target.timestampMilliseconds);
  const replaced = aligned.points.find((point) => point.timestampMilliseconds === target.timestampMilliseconds);
  assert.equal(replaced.latitude, exact.latitude);
  assert.equal(replaced.longitude, exact.longitude);
  const flat = buildTripodCandidateRiseSetArc({ ...day, referenceGroundEllipsoidalHeightMeters: [GROUND] });
  assert.equal(flat.kind, "flat");
  assert.equal(riseSetArcSegments(flat).length, 1);
  const flatTarget = flat.points[Math.floor(flat.points.length / 2)];
  const flatExact = { ...flatTarget, solutionType: "aligned", latitude: flatTarget.latitude + 0.0002 };
  const selectedFallback = selectTripodCandidateRiseSetArc(
    undefined, flat, flatExact, flatTarget.timestampMilliseconds
  );
  assert.ok(selectedFallback, "exact terrain取得待ちでも確定した候補点を返す");
  assert.deepEqual(riseSetArcSegments(selectedFallback), [], "確定点と平地の目安線を並べない");
  assert.equal(selectTripodCandidateRiseSetArc(undefined, flat, undefined, flatTarget.timestampMilliseconds), flat);
  assert.deepEqual(riseSetArcIsolatedPoints(selectedFallback), [flatExact]);
  assert.equal(
    selectTripodCandidateRiseSetArc(terrain, flat, exact, target.timestampMilliseconds).kind,
    "terrain",
    "exact terrain取得後は正確な地形線へ置き換える"
  );
});

test("1851m moon candidate stays a red dot and cannot make the Matsuyama guide turn back", () => {
  const time = Date.parse("2027-01-01T01:36:00+09:00");
  const ground = 132.215742 + 33.649397;
  const flat = buildTripodCandidateRiseSetArc({
    ...day,
    id: "moon",
    subject: {
      latitude: 33.8455768,
      longitude: 132.7655346,
      label: "松山城",
      height: ground + 20.1,
      ellipsoidalHeightMeters: ground + 20.1,
    },
    dayStart: new Date("2027-01-01T00:00:00+09:00"),
    dayEnd: new Date("2027-01-02T00:00:00+09:00"),
    lensCenterHeightMeters: 1.6,
    referenceGroundEllipsoidalHeightMeters: ground,
  });
  assert.ok(flat);
  const candidate = {
    id: "moon", label: "月", latitude: 33.8507802, longitude: 132.7465818,
    height: 58, distanceMeters: 1851, solutionType: "aligned",
  };
  const nearest = flat.points.reduce((best, point) =>
    Math.abs(point.timestampMilliseconds - time) < Math.abs(best.timestampMilliseconds - time) ? point : best);
  assert.equal(Math.round(nearest.distanceMeters), 265);
  const point = { ...candidate, timestampMilliseconds: time };
  const result = selectTripodCandidateRiseSetArc(undefined, flat, candidate, time);
  assert.deepEqual(riseSetArcSegments(result), [], "松山城の確定点に平地の目安線を重ねない");
  assert.deepEqual(riseSetArcIsolatedPoints(result), [point]);

  const terrain = { ...flat, kind: "terrain" };
  const adjustedTerrain = selectTripodCandidateRiseSetArc(terrain, undefined, candidate, time);
  assert.deepEqual(riseSetArcSegments(adjustedTerrain), riseSetArcSegments(terrain));
  assert.deepEqual(riseSetArcIsolatedPoints(adjustedTerrain), [point]);

  const pointOnly = selectTripodCandidateRiseSetArc(undefined, undefined, candidate, time);
  assert.deepEqual(riseSetArcSegments(pointOnly), []);
  assert.deepEqual(riseSetArcIsolatedPoints(pointOnly), [point]);
  assert.equal(selectTripodCandidateRiseSetArc(undefined, undefined,
    { ...candidate, solutionType: "direction-only" }, time), null);

  const entities = new EntityCollection();
  const viewer = { entities, isDestroyed: () => false, scene: { requestRender() {} } };
  const exactPointOnly = { ...pointOnly, kind: "terrain" };
  updateTripodCandidateEntities(viewer, [], [exactPointOnly]);
  assert.equal(entities.values.length, 1);
  assert.ok(entities.values[0].point.color.getValue().equals(Color.fromCssColorString("#ff2a2a")));
  assert.equal(entities.values[0].polyline, undefined);
  updateTripodCandidateEntities(viewer, [candidate], [exactPointOnly]);
  assert.equal(entities.values.length, 1, "選択マーカーと同位置の赤点を重ねて追加しない");
  assert.ok(entities.values[0].point.color.getValue().equals(Color.fromCssColorString("#ff2a2a")));
});

test("the selected minute terrain window uses exact bearings and never joins across a missing section", async () => {
  const timeline = buildRiseSetArcTimeline({ ...day, sampleMinutes: 2 });
  const middle = timeline.model.samples.findIndex((sample) => sample.rayAltitudeDegrees > 15);
  assert.ok(middle > 2);
  const selectedTime = timeline.model.samples[middle].timestampMilliseconds + 21_000;
  const nearby = terrainArcWindow(timeline, selectedTime);
  assert.equal(nearby.model.samples.length, 5);
  assert.equal(nearby.model.samples[2].timestampMilliseconds, selectedTime);
  assert.ok(nearby.model.samples[1].timestampMilliseconds < selectedTime);
  assert.ok(nearby.model.samples[3].timestampMilliseconds > selectedTime);
  const bearings = nearby.model.samples.map((sample) => terrainSectionBearing(sample.azimuthDegrees));
  let requests = 0;
  const sectionLookup = await loadInteractiveTerrainWindow(subject, MAX, bearings, undefined,
    async (points, _signal, detail, options) => {
      const index = requests++;
      assert.equal(detail, "1m");
      assert.equal(options.allowWorldTerrainFallback, false);
      assert.equal(options.gsiPurpose, "interactive");
      if (index === 2) throw new Error("この方位の地形通信だけ失敗");
      for (const point of points) {
        point.height = GROUND;
        __setGeoidHeightForTesting(point, 37);
      }
      return points;
    });
  assert.equal(requests, 5);
  assert.ok(sectionLookup);
  assert.equal(sectionLookup(bearings[2]), null);
  assert.equal(await buildTerrainRiseSetArc(nearby, sectionLookup, { yieldEverySamples: 0 }), null);
  const confirmed = await buildTerrainRiseSetArc(nearby, sectionLookup,
    { yieldEverySamples: 0, allowMissingSections: true });
  assert.ok(confirmed);
  assert.deepEqual(riseSetArcSegments(confirmed).map((segment) => segment.length), [2, 2]);
  assert.equal(await loadInteractiveTerrainWindow(subject, 100_000, bearings, undefined,
    async () => assert.fail("上限を超える直接取得をしない")), null);
});

test("a single real DEM intersection remains a point without a guide line", async () => {
  const timeline = buildRiseSetArcTimeline({ ...day, sampleMinutes: 2 });
  const valid = timeline.model.samples.filter((sample) => sample.rayAltitudeDegrees > 10);
  timeline.model.samples = valid.slice(0, 3);
  const bearing = terrainSectionBearing(timeline.model.samples[1].azimuthDegrees);
  const arc = await buildTerrainRiseSetArc(timeline, (key) =>
    section(() => key === bearing ? GROUND : 700), { yieldEverySamples: 0 });
  assert.ok(arc);
  assert.deepEqual(riseSetArcSegments(arc), []);
  const points = riseSetArcIsolatedPoints(arc);
  assert.equal(points.length, 1);
  assert.equal(points[0].timestampMilliseconds, timeline.model.samples[1].timestampMilliseconds);
});

test("confirmed line uses only shared-solver outputs and preserves the exact selected timestamp", async () => {
  const timeline = buildRiseSetArcTimeline({ ...day, sampleMinutes: 2 });
  const sampleStart = timeline.model.samples.findIndex((sample) => sample.rayAltitudeDegrees > 12);
  timeline.model.samples = timeline.model.samples.slice(sampleStart, sampleStart + 5);
  const seeds = await buildTerrainRiseSetArc(timeline, () => section(() => GROUND), { yieldEverySamples: 0 });
  assert.ok(seeds);
  const omittedTime = seeds.points[2].timestampMilliseconds;
  let attempts = 0;
  const { arc } = await confirmTerrainRiseSetArc(seeds, {
    selectedTime: omittedTime,
  }, async (batch) => {
    attempts += 1;
    assert.equal(batch[0].timestampMilliseconds, omittedTime);
    return batch.map((point) => point.timestampMilliseconds === omittedTime ? null :
      { ...point, height: point.height + 0.1, solutionType: "aligned" });
  });
  assert.equal(attempts, 1);
  assert.ok(arc);
  assert.deepEqual(riseSetArcSegments(arc).map((part) => part.length), [2, 2]);
  assert.ok(arc.points.every((point) => point.solutionType === "aligned"));
  const [before, after] = arc.segments[0];
  const exactTime = (before.timestampMilliseconds + after.timestampMilliseconds) / 2;
  const candidate = {
    ...before,
    latitude: (before.latitude + after.latitude) / 2,
    longitude: (before.longitude + after.longitude) / 2,
  };
  const selected = alignTerrainArcToExactCandidate(arc, candidate, exactTime);
  assert.deepEqual(selected.segments[0].map((point) => point.timestampMilliseconds),
    [before.timestampMilliseconds, exactTime, after.timestampMilliseconds]);
  assert.equal(selected.segments[0][1].longitude, candidate.longitude);
  assert.equal(selected.segments[0][0], before, "前後の候補を動かさない");
  assert.equal(selected.segments[0][2], after, "前後の候補を動かさない");
  const separate = alignTerrainArcToExactCandidate(arc, candidate, omittedTime);
  assert.deepEqual(riseSetArcSegments(separate), riseSetArcSegments(arc));
  assert.equal(riseSetArcIsolatedPoints(separate)[0].timestampMilliseconds, omittedTime);
});

test("verified line selects the farthest candidate after all same-time crossings are confirmed", async () => {
  const timeline = buildRiseSetArcTimeline({ ...day, sampleMinutes: 2 });
  const seeds = await buildTerrainRiseSetArc(timeline, () => section(() => GROUND), { yieldEverySamples: 0 });
  const [seed] = seeds.points.filter((point) => point.distanceMeters < MAX);
  assert.ok(seed);
  const alternate = { ...seed, distanceMeters: seed.distanceMeters - 70 };
  const singleTime = {
    ...seeds, points: [seed], segments: [[seed]],
    profileSeedAlternates: new Map([[seed.timestampMilliseconds, [alternate]]]),
  };
  const { arc } = await confirmTerrainRiseSetArc(singleTime, { selectedTime: seed.timestampMilliseconds },
    async (batch) => {
      assert.deepEqual(batch.map((point) => point.distanceMeters), [seed.distanceMeters, alternate.distanceMeters]);
      return [{ ...seed, distanceMeters: seed.distanceMeters - 100, solutionType: "aligned" },
        { ...alternate, solutionType: "aligned" }];
    });
  assert.equal(riseSetArcIsolatedPoints(arc)[0].distanceMeters, alternate.distanceMeters);
});

test("on perfectly level ground the terrain line coincides with the level-ground guide", async () => {
  const flat = buildTripodCandidateRiseSetArc({ ...day, referenceGroundEllipsoidalHeightMeters: [GROUND] });
  const timeline = buildRiseSetArcTimeline(day);
  const terrain = await buildTerrainRiseSetArc(timeline, () => section(() => GROUND), { yieldEverySamples: 0 });
  assert.ok(terrain);
  assert.equal(terrain.kind, "terrain");
  assert.equal(terrain.segments.length, 1, "level ground has no break");
  const flatByTime = new Map(flat.points.map((point) => [point.timestampMilliseconds, point]));
  let compared = 0;
  for (const point of terrain.points) {
    const expected = flatByTime.get(point.timestampMilliseconds);
    if (!expected || expected.distanceMeters >= MAX || point.distanceMeters >= MAX) continue;
    compared += 1;
    // 厳密な楕円体計算（目安の線）と、断面の線形補間（25m刻み）の差は1m未満。
    assert.ok(Math.abs(point.distanceMeters - expected.distanceMeters) < 1,
      `distance ${point.distanceMeters} vs ${expected.distanceMeters}`);
    assert.ok(groundDistance(point) > 0 && Math.abs(point.height - GROUND) < 1e-6);
    assert.ok(Math.abs(point.latitude - expected.latitude) < 1e-5);
    assert.ok(Math.abs(point.longitude - expected.longitude) < 1e-5);
  }
  assert.ok(compared > 40, `compared ${compared}`);
});

test("each vertex is where the real sight line reaches lens height above the terrain of that bearing", async () => {
  // 方位と距離で高さが変わるなだらかな起伏（±25m）。
  const heightAt = (bearing, distance) => GROUND + 25 * Math.sin(distance / 1300 + bearing / 23);
  const timeline = buildRiseSetArcTimeline({ ...day, sampleMinutes: 2 });
  const terrain = await buildTerrainRiseSetArc(
    timeline, (bearing) => section((distance) => heightAt(bearing, distance)), { yieldEverySamples: 0 }
  );
  assert.ok(terrain);
  const sampleByTime = new Map(timeline.model.samples.map((sample) => [sample.timestampMilliseconds, sample]));
  let checked = 0;
  for (const point of terrain.points) {
    if (point.distanceMeters >= MAX) continue;
    const sample = sampleByTime.get(point.timestampMilliseconds);
    const ray = buildCelestialBackwardRay(
      subject, sample.azimuthDegrees, sample.rayAltitudeDegrees, timeline.model.observer
    );
    // 独立に検算: 厳密な楕円体計算で、頂点が実際の視線上にあり、その高さが
    // 「その方位の断面の地面 + レンズ高」に一致すること。
    const onRay = rayCartographicAtDistance(ray, point.distanceMeters);
    assert.ok(Math.abs(onRay.latitude * 180 / Math.PI - point.latitude) < 1e-9);
    assert.ok(Math.abs(onRay.longitude * 180 / Math.PI - point.longitude) < 1e-9);
    const ground = heightAt(terrainSectionBearing(sample.azimuthDegrees), groundDistance(point));
    assert.ok(Math.abs(onRay.height - LENS - ground) < 0.6,
      `ray ${onRay.height - LENS} vs ground ${ground} at ${point.distanceMeters}m`);
    assert.ok(Math.abs(point.height - ground) < 0.6);
    checked += 1;
  }
  assert.ok(checked > 200, `checked ${checked}`);
  // 平らと仮定した線とは実際に違う場所を通る（標高が効いている）。
  const flat = buildTripodCandidateRiseSetArc({ ...day, sampleMinutes: 2, referenceGroundEllipsoidalHeightMeters: [GROUND] });
  const flatByTime = new Map(flat.points.map((point) => [point.timestampMilliseconds, point]));
  const largest = Math.max(...terrain.points.map((point) => {
    const other = flatByTime.get(point.timestampMilliseconds);
    return other && other.distanceMeters < MAX && point.distanceMeters < MAX
      ? Math.abs(point.distanceMeters - other.distanceMeters) : 0;
  }));
  assert.ok(largest > 100, `largest difference ${largest}`);
});

test("with several intersections the farthest one is used, like the confirmed-candidate search", () => {
  const timeline = buildRiseSetArcTimeline(day);
  // 太陽高度が7〜9度の時刻（視線は約2.1〜2.7km先で高さ55mへ降りる）。
  const sample = timeline.model.samples.find((item) => item.rayAltitudeDegrees > 7 && item.rayAltitudeDegrees < 9);
  const level = terrainIntersectionForSample(timeline.model, sample, section(() => GROUND));
  assert.equal(level.type, "hit");
  assert.equal(level.terrainObstructed, false);
  // 手前1km〜1.2kmに高さ250mの尾根を置くと、視線は尾根に入り・抜け・最後に平地へ届く（交点3つ）。
  const ridge = section((distance) => distance >= 1000 && distance <= 1200 ? 250 : GROUND);
  const withRidge = terrainIntersectionForSample(timeline.model, sample, ridge);
  assert.equal(withRidge.type, "hit");
  assert.ok(Math.abs(withRidge.rayDistanceMeters - level.rayDistanceMeters) < 1, "farthest intersection");
  assert.ok(Math.abs(withRidge.groundEllipsoidalHeightMeters - GROUND) < 1e-6);
  assert.equal(withRidge.terrainObstructed, true);
  assert.ok(withRidge.obstructionDistanceMeters > 0);
});

test("samples beyond the search range go to the limit circle only when the section covers the range", () => {
  const timeline = buildRiseSetArcTimeline(day);
  // 太陽高度1度前後: 高さ55mへ降りるのは約19km先（検索上限10kmより遠い）。
  const low = timeline.model.samples.find((item) => item.rayAltitudeDegrees > 0.6 && item.rayAltitudeDegrees < 1.4);
  assert.ok(low);
  assert.equal(terrainIntersectionForSample(timeline.model, low, section(() => GROUND)).type, "beyond");
  // 断面が5kmまでしか無ければ、その先に何があるか分からないので頂点を作らない。
  const short = {
    distancesMeters: DISTANCES.filter((distance) => distance <= 5000),
    ellipsoidalHeightsMeters: DISTANCES.filter((distance) => distance <= 5000).map(() => GROUND),
  };
  assert.equal(terrainIntersectionForSample(timeline.model, low, short).type, "none");
  // 被写体が地面より低い（視線が最初から地中）なら候補は無い。
  assert.equal(terrainIntersectionForSample(timeline.model, low, section(() => 500)).type, "none");
});

test("the line is cut where the intersection jumps to another slope, and kept whole on smooth ground", async () => {
  const timeline = buildRiseSetArcTimeline({ ...day, sampleMinutes: 2 });
  // 午後、太陽高度が8度前後の時刻の方位（平地なら交点は約2.4km先）。
  const afternoon = timeline.model.samples.filter((sample, index, all) =>
    index > all.length / 2 && sample.rayAltitudeDegrees > 7.5 && sample.rayAltitudeDegrees < 8.5
  );
  assert.ok(afternoon.length > 0);
  const middle = terrainSectionBearing(afternoon[0].azimuthDegrees);
  // その前後4度ぶんの方位だけ、1km先から高さ250mの台地が始まる。その方位では交点が
  // 台地（約1〜1.7km先）になり、隣の方位（平地・数km先）と不連続になる。
  const lookup = (bearing) => section((distance) => {
    const delta = Math.abs(((bearing - middle + 540) % 360) - 180);
    return delta <= 4 && distance >= 1000 ? 250 : GROUND;
  });
  const terrain = await buildTerrainRiseSetArc(timeline, lookup, { yieldEverySamples: 0 });
  assert.ok(terrain);
  const drawable = riseSetArcSegments(terrain);
  assert.ok(drawable.length >= 2, `segments ${drawable.length}`);
  // どの区間の中にも、平地（高さ55m）と台地（高さ250m）をまたぐ頂点の並びは無い。
  for (const segment of drawable) {
    const onPlateau = segment.filter((point) => point.distanceMeters < MAX).map((point) => point.height > 150);
    assert.ok(onPlateau.every((value) => value === onPlateau[0]), "segment mixes plateau and plain");
  }
  // 時刻順は保たれ、区間をつなげると全頂点になる。
  assert.deepEqual(terrain.segments.flat(), terrain.points);
  const times = terrain.points.map((point) => point.timestampMilliseconds);
  assert.deepEqual(times, [...times].sort((left, right) => left - right));

  // なだらかな傾斜（10kmで+60m）では切らない。
  const smooth = await buildTerrainRiseSetArc(
    timeline, () => section((distance) => GROUND + distance * 0.006), { yieldEverySamples: 0 }
  );
  assert.equal(riseSetArcSegments(smooth).length, 1);
});

test("a missing bearing section or an aborted run yields no terrain line", async () => {
  const timeline = buildRiseSetArcTimeline(day);
  const bearings = requiredTerrainBearings(timeline);
  assert.ok(bearings.length > 60 && bearings.every((bearing) => Number.isFinite(bearing) && bearing >= 0 && bearing < 360));
  assert.ok(bearings.some((bearing) => !Number.isInteger(bearing)));
  assert.equal(terrainSectionBearing(0.4), 180.4);
  assert.equal(terrainSectionBearing(179.6), 359.6);
  assert.equal(terrainSectionBearing(359.7), 179.7);
  const missingOne = (bearing) => bearing === bearings[5] ? null : section(() => GROUND);
  assert.equal(await buildTerrainRiseSetArc(timeline, missingOne, { yieldEverySamples: 0 }), null);
  const controller = new AbortController();
  controller.abort();
  assert.equal(await buildTerrainRiseSetArc(timeline, () => section(() => GROUND), { signal: controller.signal }), null);
  // 被写体が周囲の地面より低い場合は線にできる交点が無い。
  assert.equal(await buildTerrainRiseSetArc(timeline, () => section(() => 500), { yieldEverySamples: 0 }), null);
});

function precomputedFile(target, overrides = {}) {
  const distancesMeters = [8, 100, 1000, 5000, 10_000];
  return {
    schemaVersion: 1,
    format: "astrosight-precomputed-bearing-profile-v1",
    subject: { name: target.name, latitude: target.latitude, longitude: target.longitude },
    maxDistanceMeters: target.maxDistanceMeters,
    generatedAt: "2026-09-30T00:00:00.000Z",
    response: {
      version: 2,
      precomputed: true,
      distancesMeters,
      profiles: Array.from({ length: 360 }, (_, bearingDegrees) => ({
        bearingDegrees,
        ellipsoidalHeightsMeters: distancesMeters.map((distance) => 40 + bearingDegrees / 10 + distance / 1000),
        elevationSources: distancesMeters.map(() => "DEM5A"),
        computedAtIso: "2026-09-30T00:00:00.000Z",
      })),
      failedBearings: [],
      requestedBearingCount: 360,
      pointCount: 360 * distancesMeters.length,
    },
    ...overrides,
  };
}

test("built-in spots read the published file once, keep it in memory only, and retry after a failure", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; resetTerrainSectionMemoryForTests(); });
  resetTerrainSectionMemoryForTests();
  const target = PRECOMPUTED_BEARING_PROFILE_TARGETS.find((item) => item.maxDistanceMeters === 10_000);
  const builtIn = { latitude: target.latitude, longitude: target.longitude, height: 100, label: target.name };

  // 整数断面には従来の計算済みファイル、小数方位には全国DEMのexact経路がある。
  assert.deepEqual(terrainSectionSourcesFor(builtIn), ["precomputed", "exact"]);
  const arbitrary = { latitude: target.latitude + 0.0123, longitude: target.longitude, height: 100, label: "ピン" };
  assert.deepEqual(terrainSectionSourcesFor(arbitrary), ["exact"]);

  let calls = 0;
  globalThis.fetch = async (input) => {
    calls += 1;
    assert.match(String(input), /\/precomputed-bearing-profile-v1\/[0-9a-f]+\.json\.gz$/u);
    return new Response(JSON.stringify(precomputedFile(target)), { status: 200 });
  };
  const loaded = await loadTerrainSectionLookup({
    subject: builtIn, lensCenterHeightMeters: LENS, maxDistanceMeters: MAX, bearings: [0, 90, 359], revision: "none",
  });
  assert.equal(loaded.source, "precomputed");
  assert.deepEqual(Array.from(loaded.lookup(90).distancesMeters), [8, 100, 1000, 5000, 10_000]);
  assert.equal(loaded.lookup(90).ellipsoidalHeightsMeters[2], 40 + 9 + 1);
  // 日付や天体を変えて別の方位が要るようになっても、同じファイルを取り直さない。
  const again = await loadTerrainSectionLookup({
    subject: builtIn, lensCenterHeightMeters: LENS, maxDistanceMeters: MAX, bearings: [10, 200], revision: "none",
  });
  assert.equal(again.source, "precomputed");
  assert.equal(calls, 1);
  // 未配置（404）はnull。失敗は覚えず、次回はもう一度試す。
  resetTerrainSectionMemoryForTests();
  calls = 0;
  globalThis.fetch = async () => { calls += 1; return new Response("not found", { status: 404 }); };
  const request = { subject: builtIn, lensCenterHeightMeters: LENS, maxDistanceMeters: MAX, bearings: [0], revision: "none" };
  assert.equal(await loadTerrainSectionLookup(request), null);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(await loadTerrainSectionLookup(request), null);
  // 各試行で静的ファイル→exact APIの順に試すため2回ずつ。
  assert.equal(calls, 4);
});

test("fractional bearings are fetched exactly in one batch and cached", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; resetTerrainSectionMemoryForTests(); });
  resetTerrainSectionMemoryForTests();
  const arbitrary = { latitude: 35.4, longitude: 136.7, height: 100, label: "任意地点" };
  let calls = 0;
  globalThis.fetch = async (input, init) => {
    calls += 1;
    assert.match(String(input), /\/api\/bearing-profile-batch$/u);
    const request = JSON.parse(init.body);
    assert.deepEqual(request.bearings, [12.345678, 98.765432]);
    const distances = [8, 1000, 10_000];
    return new Response(JSON.stringify({
      version: 1,
      terrainProfileComplete: true,
      profiles: request.bearings.map((bearingDegrees) => ({
        bearingDegrees,
        points: distances.map((distanceMeters) => ({
          distanceMeters,
          latitude: 35.4,
          longitude: 136.7,
          ellipsoidalHeightMeters: 50 + bearingDegrees / 100,
          elevationSource: "DEM5A",
        })),
        computedAtIso: "2026-10-20T00:00:00.000Z",
      })),
      failedBearings: [],
      requestedBearingCount: request.bearings.length,
      pointCount: request.bearings.length * distances.length,
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const input = {
    subject: arbitrary,
    lensCenterHeightMeters: LENS,
    maxDistanceMeters: MAX,
    bearings: [12.345678, 98.765432],
    revision: "none",
  };
  const loaded = await loadTerrainSectionLookup(input);
  assert.equal(loaded.source, "exact");
  assert.equal(loaded.lookup(12.345678).ellipsoidalHeightsMeters.length, 3);
  const again = await loadTerrainSectionLookup(input);
  assert.equal(again.source, "exact");
  assert.equal(calls, 1);
});

function exactProfileResponse(request) {
  const distances = [8, 1000, 10_000];
  return {
    version: 1,
    terrainProfileComplete: true,
    profiles: request.bearings.map((bearingDegrees) => ({
      bearingDegrees,
      points: distances.map((distanceMeters) => ({
        distanceMeters,
        latitude: request.subjectPoint.latitude,
        longitude: request.subjectPoint.longitude,
        ellipsoidalHeightMeters: 50 + bearingDegrees / 100,
        elevationSource: "DEM5A",
      })),
      computedAtIso: "2026-10-25T00:00:00.000Z",
    })),
    failedBearings: [],
    requestedBearingCount: request.bearings.length,
    pointCount: request.bearings.length * distances.length,
  };
}

test("real-size celestial terrain lines obey the shared 120-bearing contract and stay cached", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; resetTerrainSectionMemoryForTests(); });
  resetTerrainSectionMemoryForTests();
  assert.equal(localDemExactBearingBatchLimit(10_000, true), 120);
  assert.equal(localDemExactBearingBatchLimit(10_000, false), 24);
  assert.equal(localDemExactBearingBatchLimit(100_000, true), 12);
  assert.equal(localDemExactBearingBatchLimit(100_000, false), 2);

  const bearings = Array.from({ length: 323 }, (_, index) => 0.123456 + index * 0.5);
  const requestSizes = [];
  globalThis.fetch = async (_input, init) => {
    const request = JSON.parse(init.body);
    requestSizes.push(request.bearings.length);
    return new Response(JSON.stringify(exactProfileResponse(request)), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const input = {
    subject: { latitude: 35.4, longitude: 136.7, height: 100, label: "実数試験地点" },
    lensCenterHeightMeters: LENS,
    maxDistanceMeters: MAX,
    bearings,
    revision: "real-count",
  };
  const loaded = await loadTerrainSectionLookup(input);
  assert.equal(loaded.source, "exact");
  assert.deepEqual(requestSizes, [120, 120, 83]);
  for (const bearing of bearings) assert.ok(loaded.lookup(bearing));
  const again = await loadTerrainSectionLookup(input);
  assert.equal(again.source, "exact");
  assert.deepEqual(requestSizes, [120, 120, 83], "second render reads the completed memory cache");
});

test("an older local DEM service is retried in safe 24-bearing chunks without losing exactness", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; resetTerrainSectionMemoryForTests(); });
  resetTerrainSectionMemoryForTests();
  const bearings = Array.from({ length: 121 }, (_, index) => 0.234567 + index * 0.5);
  const requestSizes = [];
  globalThis.fetch = async (_input, init) => {
    const request = JSON.parse(init.body);
    requestSizes.push(request.bearings.length);
    if (request.bearings.length > 24) {
      return new Response(JSON.stringify({ error: "exact profile bearing batch is too large" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify(exactProfileResponse(request)), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const loaded = await loadTerrainSectionLookup({
    subject: { latitude: 35.4, longitude: 136.7, height: 100, label: "旧サービス試験地点" },
    lensCenterHeightMeters: LENS,
    maxDistanceMeters: MAX,
    bearings,
    revision: "safe-retry",
  });
  assert.equal(loaded.source, "exact");
  assert.deepEqual(requestSizes, [120, 24, 24, 24, 24, 24, 1]);
  for (const bearing of bearings) assert.ok(loaded.lookup(bearing));
});

test("a published file for another place, range or with broken heights is rejected", async () => {
  const target = PRECOMPUTED_BEARING_PROFILE_TARGETS.find((item) => item.maxDistanceMeters === 10_000);
  const request = {
    subjectPoint: { latitude: target.latitude, longitude: target.longitude, height: 0, label: target.name },
    maxDistanceMeters: target.maxDistanceMeters,
  };
  const respond = (file) => async () => new Response(JSON.stringify(file), { status: 200 });
  const good = await fetchStaticPrecomputedTerrainProfile(request, undefined, respond(precomputedFile(target)));
  assert.equal(good.heightsByBearing.size, 360);
  assert.equal(good.distancesMeters.length, 5);

  const elsewhere = precomputedFile(target, {
    subject: { name: "別地点", latitude: target.latitude + 0.001, longitude: target.longitude },
  });
  assert.equal(await fetchStaticPrecomputedTerrainProfile(request, undefined, respond(elsewhere)), null);
  assert.equal(await fetchStaticPrecomputedTerrainProfile(
    request, undefined, respond(precomputedFile(target, { maxDistanceMeters: 50_000 }))
  ), null);
  const broken = precomputedFile(target);
  broken.response.profiles[7].ellipsoidalHeightsMeters[1] = null;
  assert.equal(await fetchStaticPrecomputedTerrainProfile(request, undefined, respond(broken)), null);
  const unordered = precomputedFile(target);
  unordered.response.distancesMeters[2] = 50;
  assert.equal(await fetchStaticPrecomputedTerrainProfile(request, undefined, respond(unordered)), null);
  // SPAのindex.htmlが返った場合（ファイル未配置）。
  assert.equal(await fetchStaticPrecomputedTerrainProfile(
    request, undefined, async () => new Response("<!doctype html><html></html>", { status: 200 })
  ), null);
});

test("app wiring: foreground first, priority exact times, and only verified tracks reach the maps", async () => {
  const app = await readFile(new URL("../../src/App.tsx", import.meta.url), "utf8");
  const map2d = await readFile(new URL("../../src/components/Map2DOverlay.tsx", import.meta.url), "utf8");
  const entities = await readFile(new URL("../../src/cesium/tripodCandidateEntities.ts", import.meta.url), "utf8");
  const css = await readFile(new URL("../../src/App.css", import.meta.url), "utf8");
  assert.match(app, /const ids = prioritizedRiseSetCandidateBodyIds\(priorityId\)\.filter\(\(id\) => celestialVisibility\[id\]\);/);
  assert.match(app, /buildRiseSetArcTimeline\(\{[\s\S]*?passes\[id\].*sampleMinutes: 2,/);
  assert.match(app, /const foregroundTrackBusy = timelineInteracting \|\| isBearingProfileDownloadActive \|\|[\s\S]*?tripodCandidateCalculationStatus === "calculating"/);
  assert.match(app, /activeTrackPointRef\.current\?\.abort\(\);\s*\}, \[trackFocusTime, foregroundTrackBusy\]\)/);
  assert.match(app, /if \(foreground\.busy\) continue;\s*const ordered = prioritizedExactTripodTrackTimes\(timeline, foreground\.timestamp\)/);
  assert.match(app, /const hasForegroundAnchor = foreground\.candidates\.some[\s\S]*?const timestamp = ordered\.find\(\(time\) =>\s*\(!hasForegroundAnchor \|\| time !== foreground\.timestamp\) && isMissing\(time\)\)[\s\S]*?calculateTripodTrackPoint\(\{[\s\S]*?date: new Date\(timestamp\)/);
  assert.doesNotMatch(app, /resolved\.set\(foreground\.timestamp/);
  assert.match(app, /12_000, "隣接時刻の候補点が応答しませんでした", pointController\.signal\);[\s\S]*?if \(pointController\.signal\.aborted \|\| controller\.signal\.aborted\) continue;\s*resolved\.set\(timestamp, candidate\)/);
  assert.match(app, /Math\.abs\(timestamp - foreground\.timestamp\) <= 2 \* 60_000[\s\S]*?update\(\)/);
  assert.match(app, /if \(remaining\) retry = true;\s*else completed\[id\] = true;/);
  assert.match(app, /\[5_000, 15_000, 60_000, 300_000\][\s\S]*?setTerrainArcRetrySequence/);
  assert.match(app, /createProjectTerrainArcSnapshot\(terrainArcProjectContextKey,[\s\S]*?terrainArcResult\.completed\[arc\.id\]/);
  assert.doesNotMatch(app, /buildTripodCandidateRiseSetArc|buildDisplayedTripodCandidateArcs|loadInteractiveTerrainWindow|confirmTerrainRiseSetArc/);
  // ダウンロードの完了・更新・削除で読み直す（＝自動で切り替わる）。
  assert.match(app, /terrainSectionRevision = useMemo\(\(\) => \{[\s\S]*?downloadedSpotData\.find/);
  assert.match(app, /revision: terrainSectionRevision,/);
  // 小数方位はまとめAPIから正確な断面を取得し、1度断面へフォールバックしない。
  const sections = await readFile(new URL("../../src/cache/tripodTerrainSections.ts", import.meta.url), "utf8");
  assert.match(sections, /fetchBearingProfileBatch\(/);
  assert.match(sections, /const sources = exactRequired[\s\S]*?\["exact"\]/);
  assert.match(app, /function commitManuallyPlacedSubject[\s\S]*?lastConfirmedTripodCandidatesRef\.current = \[\];[\s\S]*?setTripodCandidates\(\[\]\);/);
  assert.equal((app.match(/commitManuallyPlacedSubject\(point\);/g) ?? []).length, 3);
  // ドラッグ中も古い候補を新しい方位へ再投影せず、現在時刻の解だけを表示する。
  assert.doesNotMatch(app, /calculateKarneyDestinationPoint/);
  assert.match(app, /const displayedTripodCandidates = useMemo\(\(\) =>[\s\S]*?tripodCandidateContexts\.current\.get\(candidate\)[\s\S]*?context\.timestampMilliseconds === selectedDate\.getTime\(\)[\s\S]*?context\.maxDistanceMeters === precisionSettings\.tripodSearchMaxDistanceMeters/);
  // 両マップは同じ精密区間だけを受け取り、地形で孤立した候補は点を残す。
  for (const renderSource of [map2d, entities]) {
    assert.match(renderSource, /candidateRiseSetArcs\.filter\(\(arc\) => arc\.kind === "terrain"\)/);
    assert.match(renderSource, /riseSetArcSegments\(arc\)/);
    assert.match(renderSource, /exactArcs\.flatMap\(riseSetArcIsolatedPoints\)/);
  }
  assert.match(map2d, /<circle[\s\S]*className="map-tripod-isolated-point"/);
  assert.match(app, /alignTripodSearchBaseLines\(tripodSearchBaseLines, displayedTripodCandidates\)/);
  assert.match(map2d, /line\.confirmedAnchor \?\? localDirectionCoordinate/);
  assert.match(map2d, /"map-tripod-rise-set-arc terrain"/);
  const exactStyle = css.match(/\.map-tripod-rise-set-arc\s*\{([^}]+)\}/)?.[1];
  assert.ok(exactStyle);
  assert.match(exactStyle, /stroke:\s*rgba\(255, 42, 42, \.98\)/);
  assert.doesNotMatch(exactStyle, /stroke-dasharray:/);
  assert.match(entities, /material:\s*new ColorMaterialProperty\(ISOLATED_POINT_COLOR\.withAlpha\(0\.98\)\)/);
});
