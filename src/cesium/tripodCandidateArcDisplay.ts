import type { TripodCandidate } from "../types/celestial";
import {
  riseSetArcIsolatedPoints,
  riseSetArcSegments,
  tripodCandidatePositionKey,
  type RiseSetArcTimeline,
  type TripodCandidateRiseSetArc,
  type TripodCandidateRiseSetArcPoint,
} from "./tripodCandidateRiseSetArc";
import { buildExactTripodTrackArc } from "./tripodCandidateExactTrack";
import { alignTerrainArcToExactCandidate, selectTripodCandidateRiseSetArc } from "./tripodCandidateTerrainArc";

/** 描画中の時刻は、前景探索で確定した実座標を優先する。 */
export function buildDisplayedExactTripodTrack(
  timeline: RiseSetArcTimeline | undefined,
  storedArc: TripodCandidateRiseSetArc | undefined,
  resolved: ReadonlyMap<number, TripodCandidate | null> | undefined,
  candidate: TripodCandidate | undefined,
  timestamp: number
): TripodCandidateRiseSetArc | null {
  const terrainArc = storedArc?.kind === "terrain" ? storedArc : undefined;
  if (candidate?.solutionType !== "aligned") return terrainArc ?? null;
  if (terrainArc && (!resolved?.size || !timeline || riseSetArcSegments(terrainArc).some((segment) =>
    segment[0].timestampMilliseconds <= timestamp && timestamp <= segment[segment.length - 1].timestampMilliseconds
  ))) {
    // 現在の候補が別の地形交点に変わっても、既に確定した区間は切らない。
    return alignTerrainArcToExactCandidate(terrainArc, candidate, timestamp);
  }
  const points = new Map(resolved);
  points.set(timestamp, candidate);
  const exactArc = timeline && buildExactTripodTrackArc(timeline, points);
  if (exactArc?.points.some((point) => point.timestampMilliseconds === timestamp)) return exactArc;
  const isolated = selectTripodCandidateRiseSetArc(undefined, undefined, candidate, timestamp);
  if (exactArc) return { ...exactArc, isolatedPoints: isolated?.points };
  return isolated ? { ...isolated, kind: "terrain" } : null;
}

type ArcPoint = TripodCandidateRiseSetArcPoint;
type ArcSegment = ArcPoint[];

function displayGeometry(
  source: TripodCandidateRiseSetArc,
  segments: ArcSegment[],
  isolatedPoints: ArcPoint[] = [],
): TripodCandidateRiseSetArc {
  return {
    id: source.id,
    riseAt: source.riseAt,
    setAt: source.setAt,
    model: source.model,
    kind: source.kind,
    points: segments.flat(),
    segments,
    isolatedPoints,
  };
}

function measuredSegments(
  arc: TripodCandidateRiseSetArc,
  coveredTimes?: ReadonlySet<number>,
): ArcSegment[] {
  const segments: ArcSegment[] = [];
  const maximumDistance = arc.model?.maxDistanceMeters ?? Infinity;
  for (const original of arc.segments ?? [arc.points]) {
    let segment: ArcSegment = [];
    for (const point of original) {
      // 探索上限上の補助点と、測定済み時刻の目安点をまたいで線を結ばない。
      if (point.distanceMeters >= maximumDistance || coveredTimes?.has(point.timestampMilliseconds)) {
        if (segment.length) segments.push(segment);
        segment = [];
        continue;
      }
      segment.push(point);
    }
    if (segment.length) segments.push(segment);
  }
  return segments;
}

/** 断面から求めた点線と精密確認した実線を、それぞれの座標で描く。 */
export function buildDisplayedTripodCandidateArcs(input: {
  terrainArc?: TripodCandidateRiseSetArc;
  profileArc?: TripodCandidateRiseSetArc;
  guideArc?: TripodCandidateRiseSetArc;
  profileCoveredTimes?: ReadonlySet<number>;
  candidate?: TripodCandidate;
  timestampMilliseconds: number;
}): TripodCandidateRiseSetArc[] {
  const { terrainArc, profileArc, guideArc, candidate, timestampMilliseconds } = input;
  const terrain = terrainArc && alignTerrainArcToExactCandidate(terrainArc, candidate, timestampMilliseconds);
  const profile = profileArc && displayGeometry({ ...profileArc, kind: "profile" }, measuredSegments(profileArc));
  const terrainSegments = terrain ? riseSetArcSegments(terrain) : [];
  const profileSegments = profile ? riseSetArcSegments(profile) : [];
  const coveredTimes = new Set(input.profileCoveredTimes);
  for (const point of profile?.points ?? []) {
    coveredTimes.add(point.timestampMilliseconds);
  }

  const guideSegments = guideArc
    ? measuredSegments(guideArc, coveredTimes).filter((segment) => segment.length >= 2) : [];

  const exact = selectTripodCandidateRiseSetArc(undefined, undefined, candidate, timestampMilliseconds);
  const confirmedVertices = terrainSegments.flat();
  const shownPositions = new Set([...confirmedVertices, ...profileSegments.flat()].map(tripodCandidatePositionKey));
  const exactPoints = exact ? riseSetArcIsolatedPoints(exact) : [];
  // 点線の上にあっても、選択時刻の精密解が実線の頂点に入らなければ赤点で示す。
  for (const point of exactPoints) {
    const key = tripodCandidatePositionKey(point);
    if (!confirmedVertices.some((vertex) => vertex.timestampMilliseconds === point.timestampMilliseconds &&
      tripodCandidatePositionKey(vertex) === key)) shownPositions.delete(key);
  }
  const terrainPoints = terrain ? riseSetArcIsolatedPoints(terrain) : [];
  const profilePoints = profile ? riseSetArcIsolatedPoints(profile) : [];
  const verifiedTimes = new Set(terrain?.points.map((point) => point.timestampMilliseconds));
  for (const point of exactPoints) verifiedTimes.add(point.timestampMilliseconds);
  const isolated = [
    ...exactPoints,
    ...terrainPoints,
    ...profilePoints.filter((point) => !verifiedTimes.has(point.timestampMilliseconds)),
  ].filter((point) => {
    const key = tripodCandidatePositionKey(point);
    if (shownPositions.has(key)) return false;
    shownPositions.add(key);
    return true;
  });

  const arcs: TripodCandidateRiseSetArc[] = [];
  if (guideArc && guideSegments.length > 0) arcs.push(displayGeometry({ ...guideArc, kind: "flat" }, guideSegments));
  if (profile && profileSegments.length > 0) arcs.push(displayGeometry(profile, profileSegments));
  const dotSource = terrain ?? profile ?? exact;
  if (dotSource && (terrainSegments.length > 0 || isolated.length > 0)) {
    arcs.push(displayGeometry({ ...dotSource, kind: "terrain" }, terrainSegments, isolated));
  }
  return arcs;
}
