import type { CalculationMode } from "../types/camera";
import type { GroundPoint } from "../types/points";
import type { RefractionWeatherContext } from "../search/refractionWeather";
import type { AccuracyMode, RefractionCorrectionMode } from "../types/precision";
import type {
  RiseSetCandidateBodyId,
  TripodCandidateRiseSetArc,
  TripodCandidateRiseSetArcPoint,
} from "../cesium/tripodCandidateRiseSetArc";
import { DEVICE_CACHE_POLICIES } from "./cachePolicies";
import { deleteDeviceCache, getDeviceCache, setDeviceCache } from "./deviceCache";

const SNAPSHOT_VERSION = 4;
const BODY_IDS = new Set<RiseSetCandidateBodyId>(["sun", "moon", "milkyWay"]);

export type ProjectTerrainArcContextInput = {
  subject: GroundPoint;
  dayStart: Date;
  dayEnd: Date;
  lensCenterHeightMeters: number;
  calculationMode: CalculationMode;
  maxDistanceMeters: number;
  refractionWeather?: RefractionWeatherContext;
  accuracyMode?: AccuracyMode;
  refractionMode?: RefractionCorrectionMode;
  initialDirectionObserver?: GroundPoint;
  revision: string;
  passKey: string;
};

type StoredTerrainArc = {
  id: RiseSetCandidateBodyId;
  kind: "terrain";
  riseAtMilliseconds: number;
  setAtMilliseconds: number;
  segments: TripodCandidateRiseSetArcPoint[][];
};

export type ProjectTerrainArcSnapshot = {
  version: typeof SNAPSHOT_VERSION;
  contextKey: string;
  savedAtIso: string;
  arcs: StoredTerrainArc[];
};

/**
 * 確定線の計算条件。完全一致した場合だけ復元する。
 * 被写体は緯度経度だけでなく高さ基準も含める。
 */
export function projectTerrainArcContextKey(input: ProjectTerrainArcContextInput): string {
  return JSON.stringify({
    version: SNAPSHOT_VERSION,
    subject: [
      input.subject.latitude,
      input.subject.longitude,
      input.subject.height,
      input.subject.ellipsoidalHeightMeters ?? null,
      input.subject.orthometricHeightMeters ?? null,
      input.subject.geoidHeightMeters ?? null,
      input.subject.subjectSurfaceTarget ?? null,
      input.subject.structureHeightMeters ?? null,
    ],
    initialDirectionObserver: input.initialDirectionObserver ? [
      input.initialDirectionObserver.latitude,
      input.initialDirectionObserver.longitude,
      input.initialDirectionObserver.height,
      input.initialDirectionObserver.ellipsoidalHeightMeters ?? null,
      input.initialDirectionObserver.orthometricHeightMeters ?? null,
      input.initialDirectionObserver.geoidHeightMeters ?? null,
    ] : null,
    day: [input.dayStart.getTime(), input.dayEnd.getTime()],
    lensCenterHeightMeters: input.lensCenterHeightMeters,
    calculationMode: input.calculationMode,
    maxDistanceMeters: input.maxDistanceMeters,
    refractionWeather: input.refractionWeather ?? null,
    accuracyMode: input.accuracyMode ?? null,
    refractionMode: input.refractionMode ?? null,
    revision: input.revision,
    passKey: input.passKey,
  });
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function validPoint(
  value: unknown,
  id: RiseSetCandidateBodyId
): value is TripodCandidateRiseSetArcPoint {
  if (typeof value !== "object" || value === null) return false;
  const point = value as Partial<TripodCandidateRiseSetArcPoint>;
  if (
    point.id !== id ||
    typeof point.label !== "string" ||
    !finite(point.latitude) || point.latitude < -90 || point.latitude > 90 ||
    !finite(point.longitude) || point.longitude < -180 || point.longitude > 180 ||
    !finite(point.height) ||
    !finite(point.distanceMeters) || point.distanceMeters < 0 ||
    !finite(point.timestampMilliseconds)
  ) return false;
  if (point.solutionType !== "aligned") return false;
  if (point.lineOfSightPossiblyObstructed !== undefined &&
    typeof point.lineOfSightPossiblyObstructed !== "boolean") return false;
  if (point.obstructionDistanceMeters !== undefined &&
    (!finite(point.obstructionDistanceMeters) || point.obstructionDistanceMeters < 0)) return false;
  return true;
}

function validStoredArc(value: unknown, seen: Set<RiseSetCandidateBodyId>): value is StoredTerrainArc {
  if (typeof value !== "object" || value === null) return false;
  const arc = value as Partial<StoredTerrainArc>;
  if (
    !BODY_IDS.has(arc.id as RiseSetCandidateBodyId) ||
    seen.has(arc.id as RiseSetCandidateBodyId) ||
    arc.kind !== "terrain"
  ) return false;
  const id = arc.id as RiseSetCandidateBodyId;
  if (
    !finite(arc.riseAtMilliseconds) ||
    !finite(arc.setAtMilliseconds) ||
    arc.setAtMilliseconds <= arc.riseAtMilliseconds ||
    !Array.isArray(arc.segments) ||
    arc.segments.length === 0 ||
    arc.segments.some((segment) =>
      !Array.isArray(segment) ||
      segment.length === 0 ||
      segment.some((point) => !validPoint(point, id))
    )
  ) return false;
  seen.add(id);
  return true;
}

function validSnapshot(value: unknown): value is ProjectTerrainArcSnapshot {
  if (typeof value !== "object" || value === null) return false;
  const snapshot = value as Partial<ProjectTerrainArcSnapshot>;
  if (
    snapshot.version !== SNAPSHOT_VERSION ||
    typeof snapshot.contextKey !== "string" || snapshot.contextKey.length === 0 ||
    typeof snapshot.savedAtIso !== "string" || Number.isNaN(Date.parse(snapshot.savedAtIso)) ||
    !Array.isArray(snapshot.arcs) || snapshot.arcs.length === 0 || snapshot.arcs.length > 3 ||
    "profiles" in snapshot
  ) return false;
  const seen = new Set<RiseSetCandidateBodyId>();
  return snapshot.arcs.every((arc) => validStoredArc(arc, seen));
}

function storeArc(arc: TripodCandidateRiseSetArc): StoredTerrainArc | null {
  if (arc.kind !== "terrain" || !BODY_IDS.has(arc.id)) return null;
  const segments = (arc.segments ?? [arc.points])
    .filter((segment) => segment.length > 0)
    .map((segment) => segment.map((point) => ({ ...point })));
  const stored: StoredTerrainArc = {
    id: arc.id,
    kind: "terrain",
    riseAtMilliseconds: arc.riseAt.getTime(),
    setAtMilliseconds: arc.setAt.getTime(),
    segments,
  };
  return validStoredArc(stored, new Set()) ? stored : null;
}

export function createProjectTerrainArcSnapshot(
  contextKey: string,
  arcs: readonly TripodCandidateRiseSetArc[]
): ProjectTerrainArcSnapshot | null {
  const stored = arcs.flatMap((arc): StoredTerrainArc[] => {
    const entry = storeArc(arc);
    return entry ? [entry] : [];
  });
  if (stored.length === 0) return null;
  const snapshot: ProjectTerrainArcSnapshot = {
    version: SNAPSHOT_VERSION,
    contextKey,
    savedAtIso: new Date().toISOString(),
    arcs: stored,
  };
  return validSnapshot(snapshot) ? snapshot : null;
}

function restoreArc(arc: StoredTerrainArc): TripodCandidateRiseSetArc {
  const segments = arc.segments.map((segment) => segment.map((point) => ({ ...point })));
  return {
    id: arc.id,
    riseAt: new Date(arc.riseAtMilliseconds),
    setAt: new Date(arc.setAtMilliseconds),
    points: segments.flat(),
    segments,
    kind: "terrain",
  };
}

export function restoreProjectTerrainArcs(
  snapshot: ProjectTerrainArcSnapshot | null,
  expectedContextKey: string
): TripodCandidateRiseSetArc[] {
  if (!snapshot || !validSnapshot(snapshot) || snapshot.contextKey !== expectedContextKey) return [];
  return snapshot.arcs.map(restoreArc);
}

export async function loadProjectTerrainArcSnapshot(
  projectId: string
): Promise<ProjectTerrainArcSnapshot | null> {
  const value = await getDeviceCache<unknown>(DEVICE_CACHE_POLICIES.projectTerrainArc, projectId);
  return validSnapshot(value) ? value : null;
}

export async function saveProjectTerrainArcSnapshot(
  projectId: string,
  snapshot: ProjectTerrainArcSnapshot
): Promise<void> {
  if (!validSnapshot(snapshot)) return;
  await setDeviceCache(DEVICE_CACHE_POLICIES.projectTerrainArc, projectId, snapshot);
}

export async function deleteProjectTerrainArcSnapshot(projectId: string): Promise<void> {
  await deleteDeviceCache(DEVICE_CACHE_POLICIES.projectTerrainArc, projectId);
}
