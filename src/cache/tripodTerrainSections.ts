import { Cartographic } from "cesium";
import type { GroundPoint } from "../types/points";
import type { TerrainSection, TerrainSectionLookup } from "../cesium/tripodCandidateTerrainArc";
import {
  ABSOLUTE_MIN_DISTANCE_METERS,
  ADAPTIVE_COARSE_MAX_SPAN_METERS,
  densifyDistanceIntervals,
  logarithmicDistances,
  maximumTerrainProfileSamples,
} from "../cesium/tripodCandidates";
import { sampleTripodSupportSurface } from "../cesium/bridgeAwareTerrain";
import { geoidHeightMetersForTerrainSample } from "../cesium/worldTerrain";
import { calculateKarneyDestinationPoint } from "../geodesy/karneyGeodesic";
import { withAbortableTimeout } from "../utils/abortableSemaphore";
import { findPrecomputedBearingProfileTarget } from "../data/precomputedBearingProfileTargets";
import { idFor } from "../subjectStorage";
import {
  fetchBearingProfileBatch,
  fetchStaticPrecomputedTerrainProfile,
  type StaticPrecomputedTerrainProfile,
} from "./bearingProfileBatchClient";
import { listDownloadedSpotData, type DownloadedSpotDataRecord } from "./downloadedSpotData";
import { getBearingProfilesMany, roundCameraHeightForCacheKey } from "./tripodBearingProfileCache";
import { isBearingProfileEnabled } from "./tripodBearingProfileManager";
import { localDemExactBearingBatchLimit } from "../../server/localDemProfileLimits.ts";

/** 地形を保存し直したとき、保存済みの候補線も同じ地形版として再利用しない。 */
export function tripodTerrainDataRevision(
  record: Pick<DownloadedSpotDataRecord, "status" | "profilePoints" | "downloadedAtIso"> | undefined
): string {
  return record ? `${record.status}:${record.profilePoints}:${record.downloadedAtIso}` : "none";
}

/**
 * 2026-10-08: 三脚候補線（標高を加味した線）に使う地形の断面の読み込み。
 *
 * 1度刻みの保存済み断面は従来の表示には利用できるが、赤線には最大0.5度の
 * 横ずれを生む。赤線は exact 取得元を使い、候補点と同じ小数方位をEドライブの
 * 全国DEMからまとめて計算する。
 *   device      : ダウンロード済みの地点。端末に保存した方位ごとの断面を読む（通信なし）。
 *   precomputed : 内蔵スポットで未ダウンロードの地点。配信済みの計算済みファイルを1回取得し、
 *                 表示用にメモリへ持つだけで端末には保存しない。
 *   exact       : 全国DEMから小数方位をまとめて取得する。取得できない場合は誤差のある線を出さない。
 */
export type TerrainSectionSource = "device" | "precomputed" | "exact";

export type TerrainSectionLookupResult = {
  source: TerrainSectionSource;
  lookup: TerrainSectionLookup;
  complete: boolean;
};

/** 通信・保存領域を読まずに判定できる「この地点で使える見込みの取得元」。優先順。 */
export function terrainSectionSourcesFor(
  subject: Pick<GroundPoint, "latitude" | "longitude">
): TerrainSectionSource[] {
  const sources: TerrainSectionSource[] = [];
  const subjectId = idFor(subject as GroundPoint);
  // tryUseBearingProfileCache と同じ条件（有効化済み、または断面を保存したダウンロード記録がある）。
  if (
    isBearingProfileEnabled(subjectId) ||
    listDownloadedSpotData().some((record) => record.subjectId === subjectId && record.profilePoints > 0)
  ) sources.push("device");
  if (findPrecomputedBearingProfileTarget(subject.latitude, subject.longitude)) sources.push("precomputed");
  if (subject.latitude >= 20 && subject.latitude <= 46.5 &&
    subject.longitude >= 122 && subject.longitude <= 154) sources.push("exact");
  return sources;
}

const DEVICE_READ_BATCH_SIZE = 30;
let deviceCache: { key: string; sections: Map<number, TerrainSection> } | null = null;

async function loadDeviceSections(
  subject: GroundPoint,
  lensCenterHeightMeters: number,
  bearings: readonly number[],
  revision: string,
  signal: AbortSignal | undefined
): Promise<TerrainSectionLookup | null> {
  const subjectId = idFor(subject);
  const key = `${subjectId}|${roundCameraHeightForCacheKey(lensCenterHeightMeters)}|${revision}`;
  if (deviceCache?.key !== key) deviceCache = { key, sections: new Map() };
  const cache = deviceCache;
  const missing = bearings.filter((bearing) => !cache.sections.has(bearing));
  for (let start = 0; start < missing.length; start += DEVICE_READ_BATCH_SIZE) {
    if (signal?.aborted) return null;
    const batch = missing.slice(start, start + DEVICE_READ_BATCH_SIZE);
    const profiles = await getBearingProfilesMany(subjectId, lensCenterHeightMeters, batch);
    for (let index = 0; index < batch.length; index += 1) {
      const profile = profiles[index];
      // 1方位でも欠けていれば、その地点は断面が揃っていない（一部だけの線は出さない）。
      if (!profile || profile.points.length < 2) return null;
      // 保存形式は1点ごとのオブジェクト（緯度経度つき）。線の計算に要るのは距離と標高
      // だけなので、数値の配列へ詰め直して元のオブジェクトは手放す。
      const distancesMeters = new Float64Array(profile.points.length);
      const ellipsoidalHeightsMeters = new Float64Array(profile.points.length);
      profile.points.forEach((point, pointIndex) => {
        distancesMeters[pointIndex] = point.distanceMeters;
        ellipsoidalHeightsMeters[pointIndex] = point.ellipsoidalHeightMeters;
      });
      cache.sections.set(batch[index], { distancesMeters, ellipsoidalHeightsMeters });
    }
  }
  if (signal?.aborted) return null;
  return (bearing) => cache.sections.get(bearing) ?? null;
}

const PRECOMPUTED_CACHE_MAX_ENTRIES = 2;
const precomputedCache = new Map<string, Promise<StaticPrecomputedTerrainProfile | null>>();

async function loadPrecomputedSections(
  subject: GroundPoint,
  bearings: readonly number[],
  signal: AbortSignal | undefined
): Promise<TerrainSectionLookup | null> {
  const target = findPrecomputedBearingProfileTarget(subject.latitude, subject.longitude);
  if (!target) return null;
  const key = `${target.latitude.toFixed(7)},${target.longitude.toFixed(7)},${target.maxDistanceMeters}`;
  let pending = precomputedCache.get(key);
  if (!pending) {
    // 取得そのものは呼び出し元の中止に連動させない。日付や天体を切り替えて計算を
    // やり直すたびに、同じファイルの取得を最初からやり直さないため。
    pending = fetchStaticPrecomputedTerrainProfile({
      subjectPoint: { ...subject, latitude: target.latitude, longitude: target.longitude },
      maxDistanceMeters: target.maxDistanceMeters,
    }).catch(() => null);
    precomputedCache.set(key, pending);
    // 失敗（未配置・通信不良）は覚えない。次に必要になった時にもう一度試す。
    void pending.then((profile) => {
      if (!profile && precomputedCache.get(key) === pending) precomputedCache.delete(key);
    });
    while (precomputedCache.size > PRECOMPUTED_CACHE_MAX_ENTRIES) {
      const oldest = precomputedCache.keys().next().value;
      if (oldest === undefined || oldest === key) break;
      precomputedCache.delete(oldest);
    }
  }
  const profile = await pending;
  if (!profile || signal?.aborted) return null;
  if (bearings.some((bearing) => !profile.heightsByBearing.has(bearing))) return null;
  return (bearing) => {
    const ellipsoidalHeightsMeters = profile.heightsByBearing.get(bearing);
    return ellipsoidalHeightsMeters
      ? { distancesMeters: profile.distancesMeters, ellipsoidalHeightsMeters }
      : null;
  };
}

let exactCache: { key: string; sections: Map<number, TerrainSection> } | null = null;

function exactBearingKey(bearing: number): number {
  return Math.round(bearing * 1_000_000) / 1_000_000;
}

const MAX_INTERACTIVE_WINDOW_POINTS = 1_800;
const INTERACTIVE_WINDOW_TIMEOUT_MS = 8_000;

/** 一括取得が使えないときだけ、現在時刻付近を候補点と同じDEM経路で補う。 */
export async function loadInteractiveTerrainWindow(
  subject: GroundPoint,
  maxDistanceMeters: number,
  bearings: readonly number[],
  signal?: AbortSignal,
  sample = sampleTripodSupportSurface
): Promise<TerrainSectionLookup | null> {
  if (signal?.aborted || bearings.length === 0 || bearings.length > 5) return null;
  const distances = densifyDistanceIntervals(
    logarithmicDistances({ minMeters: ABSOLUTE_MIN_DISTANCE_METERS, maxMeters: maxDistanceMeters }, 32),
    ADAPTIVE_COARSE_MAX_SPAN_METERS, maximumTerrainProfileSamples(maxDistanceMeters)
  );
  if (distances.length * bearings.length > MAX_INTERACTIVE_WINDOW_POINTS) return null;

  const sections = new Map<number, TerrainSection>();
  const geoidModule = import("../../server/jpgeo2024Local.ts");
  try {
    await withAbortableTimeout(async (operationSignal) => {
      await Promise.allSettled(bearings.map(async (bearing) => {
        const coordinates = distances.map((distance) => calculateKarneyDestinationPoint(subject, bearing, distance));
        const points = coordinates.map(({ longitude, latitude }) => Cartographic.fromDegrees(longitude, latitude));
        const [heights, geoid] = await Promise.all([
          sample(points, operationSignal, "1m", { allowWorldTerrainFallback: false, gsiPurpose: "interactive" }),
          geoidModule,
        ]);
        if (operationSignal.aborted || heights.length !== points.length) return;
        const usable = heights.map((point, index) => {
          const usedGeoid = geoidHeightMetersForTerrainSample(point);
          const { latitude, longitude } = coordinates[index];
          const exactGeoid = geoid.lookupLocalJpgeo2024Height(latitude, longitude);
          return usedGeoid !== undefined && exactGeoid !== null
            ? point.height - usedGeoid + exactGeoid
            : Number.NaN;
        });
        // 取得できない標高はそのまま欠落として残し、交点計算が欠落をまたがないようにする。
        if (usable.some((height, index) => index > 0 &&
          Number.isFinite(height) && Number.isFinite(usable[index - 1]))) {
          sections.set(exactBearingKey(bearing), { distancesMeters: distances, ellipsoidalHeightsMeters: usable });
        }
      }));
    }, INTERACTIVE_WINDOW_TIMEOUT_MS, "選択時刻付近の地形取得がタイムアウトしました", signal);
  } catch (error) {
    if (signal?.aborted) throw signal.reason ?? error;
  }
  return sections.size > 0 ? (bearing) => sections.get(exactBearingKey(bearing)) ?? null : null;
}

type LoadTerrainSectionsInput = {
  subject: GroundPoint;
  lensCenterHeightMeters: number;
  maxDistanceMeters: number;
  bearings: readonly number[];
  revision: string;
  signal?: AbortSignal;
  allowPartial?: boolean;
  onProgress?: (result: TerrainSectionLookupResult) => void;
};

const PROGRESSIVE_EXACT_BATCH_TIMEOUT_MS = 12_000;
const PROGRESSIVE_EXACT_MAX_CONSECUTIVE_MISSES = 2;

async function loadExactSections(input: LoadTerrainSectionsInput): Promise<TerrainSectionLookupResult | null> {
  const { subject, lensCenterHeightMeters, maxDistanceMeters, bearings, revision, signal, allowPartial, onProgress } = input;
  const key = `${idFor(subject)}|${maxDistanceMeters}|${revision}`;
  if (exactCache?.key !== key) exactCache = { key, sections: new Map() };
  const cache = exactCache;
  const normalizedBearings = [...new Set(bearings.map(exactBearingKey))];
  const missing = normalizedBearings.filter((bearing) => !cache.sections.has(bearing));
  const preferredBatchSize = localDemExactBearingBatchLimit(maxDistanceMeters, true);
  const safeBatchSize = localDemExactBearingBatchLimit(maxDistanceMeters, false);
  // 最初の断面を早く表示するため、途中表示時は一度の取得を小さくする。
  const batchSize = allowPartial ? Math.min(preferredBatchSize, safeBatchSize * 2) : preferredBatchSize;
  const queue: number[][] = [];
  for (let start = 0; start < missing.length; start += batchSize) {
    queue.push(missing.slice(start, start + batchSize));
  }

  const snapshot = (): TerrainSectionLookupResult | null => {
    const sections = new Map<number, TerrainSection>();
    for (const bearing of normalizedBearings) {
      const section = cache.sections.get(bearing);
      if (section) sections.set(bearing, section);
    }
    return sections.size > 0 ? {
      source: "exact",
      lookup: (bearing) => sections.get(exactBearingKey(bearing)) ?? null,
      complete: sections.size === normalizedBearings.length,
    } : null;
  };

  const cached = allowPartial && onProgress ? snapshot() : null;
  if (cached && !signal?.aborted) onProgress?.(cached);
  let consecutiveMisses = 0;
  while (queue.length > 0) {
    if (signal?.aborted) return null;
    const batch = queue.shift()!;
    const unresolved = batch.filter((bearing) => !cache.sections.has(bearing));
    if (unresolved.length === 0) continue;
    const request = {
      subjectPoint: subject,
      cameraSettings: { lensCenterHeightMeters },
      bearings: unresolved,
      maxDistanceMeters,
    };
    const response = allowPartial
      ? await withAbortableTimeout(
          (requestSignal) => fetchBearingProfileBatch(request, requestSignal),
          PROGRESSIVE_EXACT_BATCH_TIMEOUT_MS, "地形断面が応答しませんでした", signal
        ).catch(() => null)
      : await fetchBearingProfileBatch(request, signal);
    if (signal?.aborted) return null;

    const batchKeys = new Set(unresolved);
    const seen = new Set(response?.failedBearings.map(({ bearingDegrees }) => exactBearingKey(bearingDegrees)));
    const completed = new Map<number, TerrainSection>();
    for (const profile of response?.profiles ?? []) {
      if (!profile || !Number.isFinite(profile.bearingDegrees)) continue;
      const profileKey = exactBearingKey(profile.bearingDegrees);
      if (!batchKeys.has(profileKey)) continue;
      if (seen.has(profileKey)) {
        completed.delete(profileKey);
        continue;
      }
      seen.add(profileKey);
      if (!Array.isArray(profile.points) || profile.points.length < 2 || profile.points.some((point, index) =>
        !point || !Number.isFinite(point.distanceMeters) || point.distanceMeters < 0 ||
        !Number.isFinite(point.ellipsoidalHeightMeters) ||
        (index > 0 && point.distanceMeters <= profile.points[index - 1]?.distanceMeters)
      )) continue;
      const distancesMeters = new Float64Array(profile.points.length);
      const ellipsoidalHeightsMeters = new Float64Array(profile.points.length);
      profile.points.forEach((point, index) => {
        distancesMeters[index] = point.distanceMeters;
        ellipsoidalHeightsMeters[index] = point.ellipsoidalHeightMeters;
      });
      completed.set(profileKey, { distancesMeters, ellipsoidalHeightsMeters });
    }
    for (const [bearing, section] of completed) cache.sections.set(bearing, section);
    if (allowPartial && onProgress && completed.size > 0) {
      const available = snapshot();
      if (available) onProgress(available);
    }

    const stillMissing = unresolved.filter((bearing) => !cache.sections.has(bearing));
    if (stillMissing.length > 0) {
      if (unresolved.length > safeBatchSize) {
        const split: number[][] = [];
        for (let start = 0; start < stillMissing.length; start += safeBatchSize) {
          split.push(stillMissing.slice(start, start + safeBatchSize));
        }
        queue.unshift(...split);
      } else if (!allowPartial) {
        return null;
      }
    }
    consecutiveMisses = response ? 0 : consecutiveMisses + 1;
    // 応答がない場合は小さくしてからも失敗した時点で、残りを一律に再要求しない。
    if (allowPartial && unresolved.length <= safeBatchSize &&
      consecutiveMisses >= PROGRESSIVE_EXACT_MAX_CONSECUTIVE_MISSES) break;
  }
  const result = snapshot();
  return result && (result.complete || allowPartial) ? result : null;
}

/**
 * 既定では必要な方位の断面がすべて揃ってから返す。
 * allowPartial は小数方位の確かな断面だけを途中表示に使う呼び出し向け。
 * revision はダウンロード済みデータの状態を表す文字列。ダウンロードの完了・更新・削除で
 * 変わる値を渡すと、端末から読み直す。
 */
export async function loadTerrainSectionLookup(input: LoadTerrainSectionsInput): Promise<TerrainSectionLookupResult | null> {
  if (input.bearings.length === 0) return null;
  // 小数方位は1度保存データへ丸めない。exactが得られない場合は誤った赤線を
  // 出さずnullにして、候補点との不一致を見せない。
  const exactRequired = input.bearings.some((bearing) => !Number.isInteger(bearing));
  const sources = exactRequired
    ? (["exact"] as const)
    : terrainSectionSourcesFor(input.subject);
  for (const source of sources) {
    if (input.signal?.aborted) return null;
    if (source === "exact") {
      const result = await loadExactSections(input);
      if (result) return result;
      continue;
    }
    const lookup = source === "device"
      ? await loadDeviceSections(
          input.subject, input.lensCenterHeightMeters, input.bearings, input.revision, input.signal
        )
      : await loadPrecomputedSections(input.subject, input.bearings, input.signal);
    if (lookup) return { source, lookup, complete: true };
  }
  return null;
}

/** テスト用: メモリ上の断面を捨てる。 */
export function resetTerrainSectionMemoryForTests(): void {
  deviceCache = null;
  precomputedCache.clear();
  exactCache = null;
}
