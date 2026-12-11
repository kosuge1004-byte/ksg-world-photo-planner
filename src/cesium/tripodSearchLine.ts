import type { CelestialBodyId, CelestialScreenPoint, CelestialVisibility, TripodCandidate } from "../types/celestial";
import { calculateKarneyDestinationPoint, calculateKarneyLineMetrics } from "../geodesy/karneyGeodesic";
import type { GroundPoint } from "../types/points";
export const TRIPOD_SEARCH_BASE_LINE_DISTANCE_METERS = 250_000;

export type TripodSearchBaseLine = {
  id: CelestialBodyId;
  label: string;
  bearingDegrees: number;
  start: GroundPoint;
  end: GroundPoint;
  confirmedAnchor?: Pick<GroundPoint, "latitude" | "longitude">;
};

function destinationGroundPoint(
  origin: GroundPoint,
  bearingDegrees: number,
  distanceMeters: number
): GroundPoint {
  const destination = calculateKarneyDestinationPoint(
    origin,
    bearingDegrees,
    distanceMeters
  );

  return {
    ...destination,
    height: origin.height + 0.2,
    label: `${origin.label ?? "被写体"}からの三脚探索基礎ライン終端`,
  };
}

export function alignTripodSearchBaseLines(
  lines: TripodSearchBaseLine[],
  candidates: readonly TripodCandidate[]
): TripodSearchBaseLine[] {
  return lines.map((line) => {
    const candidate = candidates.find((point) => point.id === line.id &&
      point.solutionType !== "preliminary" && point.solutionType !== "direction-only");
    if (!candidate || !Number.isFinite(candidate.latitude) || !Number.isFinite(candidate.longitude) ||
      !Number.isFinite(candidate.height)) return line;
    const { bearingDegrees, distanceMeters } = calculateKarneyLineMetrics(line.start, candidate);
    if (distanceMeters < 1) return line;
    return {
      ...line,
      bearingDegrees,
      end: destinationGroundPoint(line.start, bearingDegrees, TRIPOD_SEARCH_BASE_LINE_DISTANCE_METERS),
      confirmedAnchor: { latitude: candidate.latitude, longitude: candidate.longitude },
    };
  });
}

/**
 * 被写体と現在時刻の天体方向を結ぶ関係を地表へ投影した基礎線。
 * 時間軸とともに天体方位が変わると線も動き、出から入までの候補線との
 * 交点が現在時刻の三脚候補点として見える。
 */
export function buildTripodSearchBaseLines(
  subject: GroundPoint | null,
  points: CelestialScreenPoint[],
  visibility: CelestialVisibility
): TripodSearchBaseLine[] {
  if (!subject) return [];
  return points.flatMap((point) => {
    if (!visibility[point.id] || point.altitudeDegrees <= 0) return [];
    const bearingDegrees = (point.azimuthDegrees + 180) % 360;
    return [{
      id: point.id,
      label: point.label,
      bearingDegrees,
      start: subject,
      end: destinationGroundPoint(
        subject,
        bearingDegrees,
        TRIPOD_SEARCH_BASE_LINE_DISTANCE_METERS
      ),
    }];
  });
}
