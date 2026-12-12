import { Math as CesiumMath } from "cesium";
import { calculateKarneyLineMetrics } from "../geodesy/karneyGeodesic";
import type { TripodCandidate } from "../types/celestial";
import {
  sampleRiseSetArcAt,
  type RiseSetArcModel,
  type RiseSetArcSample,
  type RiseSetArcTimeline,
  type TripodCandidateRiseSetArc,
  type TripodCandidateRiseSetArcPoint,
} from "./tripodCandidateRiseSetArc";
import {
  buildCelestialBackwardRay,
  rayCartographicAtDistance,
  sightlineDistanceToEllipsoidalHeightMeters,
  type CelestialSubjectRay,
} from "./tripodCandidates";

const MAX_SAMPLE_GAP_MS = 2 * 60_000;
const MIN_BRANCH_JUMP_METERS = 80;
const EXPECTED_TRAVEL_MULTIPLIER = 2.5;

function canSearchSample(sample: RiseSetArcSample): boolean {
  return Number.isFinite(sample.azimuthDegrees) &&
    Number.isFinite(sample.rayAltitudeDegrees) &&
    sample.rayAltitudeDegrees > 0;
}

function canonicalSamples(timeline: RiseSetArcTimeline): Map<number, RiseSetArcSample> {
  const rise = timeline.riseAt.getTime();
  const set = timeline.setAt.getTime();
  return new Map(timeline.model.samples
    .filter((sample) => sample.timestampMilliseconds >= rise && sample.timestampMilliseconds <= set)
    .map((sample) => [sample.timestampMilliseconds, sample]));
}

/** 選択時刻を優先しても、規定の2分間隔のサンプルは置き換えない。 */
export function prioritizedExactTripodTrackTimes(timeline: RiseSetArcTimeline, focusTime: number): number[] {
  const samples = canonicalSamples(timeline);
  if (!samples.has(focusTime)) {
    const focus = sampleRiseSetArcAt(timeline, focusTime);
    if (focus) samples.set(focusTime, focus);
  }
  const times = [...samples.values()].filter(canSearchSample).map(({ timestampMilliseconds }) => timestampMilliseconds);
  if (!Number.isFinite(focusTime)) return times.sort((a, b) => a - b);
  return times.sort((a, b) => Math.abs(a - focusTime) - Math.abs(b - focusTime) || a - b);
}

function alignedCandidate(
  candidate: TripodCandidate | null | undefined,
  timeline: RiseSetArcTimeline,
): candidate is TripodCandidate {
  return candidate?.id === timeline.id && candidate.solutionType === "aligned" &&
    Number.isFinite(candidate.latitude) && Math.abs(candidate.latitude) <= 90 &&
    Number.isFinite(candidate.longitude) && Math.abs(candidate.longitude) <= 180 &&
    Number.isFinite(candidate.height) &&
    Number.isFinite(candidate.distanceMeters) && candidate.distanceMeters > 0 &&
    candidate.distanceMeters <= timeline.model.maxDistanceMeters;
}

function rayPositionAtHeight(ray: CelestialSubjectRay, height: number) {
  const distance = sightlineDistanceToEllipsoidalHeightMeters(ray, height);
  if (distance === null) return null;
  const point = rayCartographicAtDistance(ray, distance);
  return point ? {
    latitude: CesiumMath.toDegrees(point.latitude),
    longitude: CesiumMath.toDegrees(point.longitude),
    height,
    label: "",
  } : null;
}

function expectedGroundTravel(
  from: CelestialSubjectRay,
  to: CelestialSubjectRay,
  height: number,
): number | null {
  const start = rayPositionAtHeight(from, height);
  const end = rayPositionAtHeight(to, height);
  return start && end ? calculateKarneyLineMetrics(start, end).distanceMeters : null;
}

type TrackVertex = { point: TripodCandidateRiseSetArcPoint; sample: RiseSetArcSample };

function connectsOnSameBranch(previous: TrackVertex, current: TrackVertex, model: RiseSetArcModel): boolean {
  const gap = current.point.timestampMilliseconds - previous.point.timestampMilliseconds;
  if (gap <= 0 || gap > MAX_SAMPLE_GAP_MS) return false;
  const actual = calculateKarneyLineMetrics(previous.point, current.point).distanceMeters;
  if (actual <= MIN_BRANCH_JUMP_METERS) return true;

  // 前後の天体方向による自然な移動量を両地点のレンズ高で見積もる。
  // この見積もりは枝の切り替わりを検出するだけで、表示座標には使わない。
  const { subject, observer, lensCenterHeightMeters } = model;
  const from = buildCelestialBackwardRay(
    subject, previous.sample.azimuthDegrees, previous.sample.rayAltitudeDegrees, observer,
  );
  const to = buildCelestialBackwardRay(
    subject, current.sample.azimuthDegrees, current.sample.rayAltitudeDegrees, observer,
  );
  if (!from || !to) return false;
  const departures = [previous.point.height, current.point.height]
    .map((height) => expectedGroundTravel(from, to, height + lensCenterHeightMeters));
  return departures.every((expected) => expected !== null && actual <= expected * EXPECTED_TRAVEL_MULTIPLIER);
}

/** 精密探索が返した座標だけを、存在が確認できた時刻順に結ぶ。 */
export function buildExactTripodTrackArc(
  timeline: RiseSetArcTimeline,
  results: ReadonlyMap<number, TripodCandidate | null>,
): TripodCandidateRiseSetArc | null {
  const samples = canonicalSamples(timeline);
  for (const time of results.keys()) {
    if (samples.has(time)) continue;
    const sample = sampleRiseSetArcAt(timeline, time);
    if (sample && canSearchSample(sample)) samples.set(time, sample);
  }

  const segments: TripodCandidateRiseSetArcPoint[][] = [];
  let segment: TripodCandidateRiseSetArcPoint[] = [];
  let previous: TrackVertex | undefined;
  const endSegment = () => {
    if (segment.length > 0) segments.push(segment);
    segment = [];
    previous = undefined;
  };

  const ordered = [...samples.values()].sort((a, b) => a.timestampMilliseconds - b.timestampMilliseconds);
  for (const sample of ordered) {
    const { timestampMilliseconds } = sample;
    const candidate = results.get(timestampMilliseconds);
    if (!canSearchSample(sample) || !alignedCandidate(candidate, timeline)) {
      endSegment();
      continue;
    }
    const point = { ...candidate, timestampMilliseconds };
    const current = { point, sample };
    if (previous && !connectsOnSameBranch(previous, current, timeline.model)) endSegment();
    segment.push(point);
    previous = current;
  }
  endSegment();

  return segments.length > 0 ? {
    id: timeline.id,
    riseAt: timeline.riseAt,
    setAt: timeline.setAt,
    model: timeline.model,
    kind: "terrain",
    points: segments.flat(),
    segments,
  } : null;
}
