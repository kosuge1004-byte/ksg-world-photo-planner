import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { indexedDB } from "fake-indexeddb";

globalThis.indexedDB = indexedDB;

const {
  createProjectTerrainArcSnapshot,
  deleteProjectTerrainArcSnapshot,
  loadProjectTerrainArcSnapshot,
  projectTerrainArcContextKey,
  restoreProjectTerrainArcs,
  saveProjectTerrainArcSnapshot,
} = await import("../../src/cache/projectTerrainArcCache.ts");

const subject = {
  latitude: 35.681236,
  longitude: 139.767125,
  height: 42.5,
  ellipsoidalHeightMeters: 42.5,
  orthometricHeightMeters: 3.1,
  geoidHeightMeters: 39.4,
  subjectSurfaceTarget: "structure-roof",
  structureHeightMeters: 20,
  label: "テスト建物",
};

const initialDirectionObserver = {
  latitude: 35.680001,
  longitude: 139.760002,
  height: 51.25,
  ellipsoidalHeightMeters: 51.25,
  orthometricHeightMeters: 11.85,
  geoidHeightMeters: 39.4,
  label: "初期探索方向の観測点",
};

function context(overrides = {}) {
  return {
    subject,
    dayStart: new Date("2026-11-15T00:00:00+09:00"),
    dayEnd: new Date("2026-11-15T23:59:59.999+09:00"),
    lensCenterHeightMeters: 1.6,
    calculationMode: "pro",
    maxDistanceMeters: 10_000,
    revision: "complete:126720:2026-11-15T01:00:00.000Z",
    passKey: "sun:day,moon:day,milkyWay:day",
    ...overrides,
  };
}

function point(timestampMilliseconds, latitude, longitude, distanceMeters) {
  return {
    id: "moon",
    label: "月",
    latitude,
    longitude,
    height: 12,
    distanceMeters,
    solutionType: "aligned",
    timestampMilliseconds,
  };
}

function exactArc() {
  const first = point(Date.parse("2026-11-15T09:00:00Z"), 35.68, 139.76, 900);
  const second = point(Date.parse("2026-11-15T09:02:00Z"), 35.679, 139.759, 1_050);
  return {
    id: "moon",
    riseAt: new Date("2026-11-15T08:00:00Z"),
    setAt: new Date("2026-11-15T20:00:00Z"),
    points: [first, second],
    segments: [[first, second]],
    kind: "terrain",
    // 大きい再計算用modelは保存しないことも確認する。
    model: { shouldNotPersist: true },
  };
}

test("プリセットの確定線は日時と計算条件が同じ場合だけ復元される", () => {
  const key = projectTerrainArcContextKey(context());
  const snapshot = createProjectTerrainArcSnapshot(key, [exactArc()]);
  assert.ok(snapshot);
  assert.equal(snapshot.version, 4);
  assert.equal(snapshot.arcs[0].kind, "terrain");
  assert.equal("profiles" in snapshot, false);
  assert.equal(JSON.stringify(snapshot).includes("shouldNotPersist"), false);

  const restored = restoreProjectTerrainArcs(snapshot, key);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].kind, "terrain");
  assert.ok(restored[0].riseAt instanceof Date);
  assert.ok(restored[0].setAt instanceof Date);
  assert.equal(restored[0].points.length, 2);
  assert.equal(restored[0].model, undefined);

  const differentLensKey = projectTerrainArcContextKey(context({ lensCenterHeightMeters: 1.7 }));
  assert.deepEqual(restoreProjectTerrainArcs(snapshot, differentLensKey), []);
});

test("共有結果のキーは初期方向の観測点と両方の高さ基準まで完全一致させる", () => {
  const key = projectTerrainArcContextKey(context({ initialDirectionObserver }));
  assert.notEqual(key, projectTerrainArcContextKey(context()));
  for (const [property, value] of [
    ["latitude", initialDirectionObserver.latitude + 1e-10],
    ["longitude", initialDirectionObserver.longitude + 1e-10],
    ["height", initialDirectionObserver.height + 1e-10],
    ["ellipsoidalHeightMeters", initialDirectionObserver.ellipsoidalHeightMeters + 1e-10],
    ["orthometricHeightMeters", initialDirectionObserver.orthometricHeightMeters + 1e-10],
    ["geoidHeightMeters", initialDirectionObserver.geoidHeightMeters + 1e-10],
  ]) {
    assert.notEqual(key, projectTerrainArcContextKey(context({
      initialDirectionObserver: { ...initialDirectionObserver, [property]: value },
    })), property);
  }
});

test("terrainかつalignedの完成済みアーク以外は保存しない", () => {
  const key = projectTerrainArcContextKey(context());
  const flat = { ...exactArc(), kind: "flat" };
  const profile = { ...exactArc(), kind: "profile" };
  const preliminaryPoints = exactArc().points.map((item) => ({ ...item, solutionType: "preliminary" }));
  const preliminaryTerrain = {
    ...exactArc(),
    points: preliminaryPoints,
    segments: [preliminaryPoints],
  };
  const unknownBody = { ...exactArc(), id: "venus" };
  assert.equal(createProjectTerrainArcSnapshot(key, [flat]), null);
  assert.equal(createProjectTerrainArcSnapshot(key, [profile]), null);
  assert.equal(createProjectTerrainArcSnapshot(key, [preliminaryTerrain]), null);
  assert.equal(createProjectTerrainArcSnapshot(key, [unknownBody]), null);

  const mixed = createProjectTerrainArcSnapshot(key, [flat, preliminaryTerrain, exactArc()]);
  assert.ok(mixed);
  assert.deepEqual(mixed.arcs.map(({ id }) => id), ["moon"]);
});

test("単独の地形交点をプリセットに保存しても線は作らない", () => {
  const key = projectTerrainArcContextKey(context());
  const arc = exactArc();
  const points = [arc.points[0]];
  const snapshot = createProjectTerrainArcSnapshot(key, [{ ...arc, points, segments: [points] }]);
  assert.ok(snapshot);
  assert.deepEqual(restoreProjectTerrainArcs(snapshot, key)[0].segments, [points]);
});

test("v1/v2/v3と断面近似プロファイル入りスキーマを復元しない", () => {
  const key = projectTerrainArcContextKey(context());
  const snapshot = createProjectTerrainArcSnapshot(key, [exactArc()]);
  assert.ok(snapshot);
  assert.deepEqual(restoreProjectTerrainArcs({ ...snapshot, version: 1 }, key), []);
  assert.deepEqual(restoreProjectTerrainArcs({ ...snapshot, version: 2 }, key), []);
  assert.deepEqual(restoreProjectTerrainArcs({ ...snapshot, version: 3 }, key), []);
  assert.deepEqual(restoreProjectTerrainArcs({ ...snapshot, profiles: [] }, key), []);

  const mislabeledSolid = structuredClone(snapshot);
  mislabeledSolid.arcs[0].segments[0][0].solutionType = "preliminary";
  assert.deepEqual(restoreProjectTerrainArcs(mislabeledSolid, key), []);
});

test("確定線はIndexedDBでプリセットIDごとに永続化・削除できる", async () => {
  const projectId = "preset-terrain-line-test";
  const key = projectTerrainArcContextKey(context());
  const snapshot = createProjectTerrainArcSnapshot(key, [exactArc()]);
  assert.ok(snapshot);
  await saveProjectTerrainArcSnapshot(projectId, snapshot);
  const loaded = await loadProjectTerrainArcSnapshot(projectId);
  assert.ok(loaded);
  assert.equal(restoreProjectTerrainArcs(loaded, key).length, 1);

  // 旧形式を保存しようとしても、既存のv4端末キャッシュを壊さない。
  await saveProjectTerrainArcSnapshot(projectId, { ...snapshot, version: 3, profiles: [] });
  const stillLoaded = await loadProjectTerrainArcSnapshot(projectId);
  assert.equal(stillLoaded?.version, 4);
  assert.equal(restoreProjectTerrainArcs(stillLoaded, key).length, 1);

  await deleteProjectTerrainArcSnapshot(projectId);
  assert.equal(await loadProjectTerrainArcSnapshot(projectId), null);
});

test("複数天体の完成済みアークだけを保存し、同じ天体の重複は拒否する", () => {
  const key = projectTerrainArcContextKey(context());
  const moon = exactArc();
  const sunPoints = moon.points.map((item) => ({ ...item, id: "sun", label: "太陽" }));
  const sun = { ...moon, id: "sun", points: sunPoints, segments: [sunPoints] };
  const snapshot = createProjectTerrainArcSnapshot(key, [moon, sun]);
  assert.ok(snapshot);
  assert.deepEqual(restoreProjectTerrainArcs(snapshot, key).map(({ id }) => id), ["moon", "sun"]);
  assert.equal(createProjectTerrainArcSnapshot(key, [moon, exactArc()]), null);
});

test("プリセットの保存・読込・削除と候補線キャッシュが接続されている", () => {
  const app = readFileSync(new URL("../../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /const terrainArcSnapshot = useMemo[\s\S]*createProjectTerrainArcSnapshot\(\s*terrainArcProjectContextKey,\s*(?:exactArcs|Object\.values\([\s\S]*?\.filter\()/);
  assert.match(app, /function commitProjectSave[\s\S]*const snapshot = terrainArcSnapshot;[\s\S]*saveProjectTerrainArcSnapshot/);
  assert.match(app, /loadPlannerProject[\s\S]*loadProjectTerrainArcSnapshot[\s\S]*setSubjectPoint/);
  assert.match(app, /const restoredArcs = restoreProjectTerrainArcs[\s\S]*terrainArcResultRef\.current = restored/);
  assert.doesNotMatch(app, /restoreProjectTerrainArcProfiles|ProjectTerrainArcProfiles/);
  assert.match(app, /removePlannerProject[\s\S]*deleteProjectTerrainArcSnapshot/);
});
