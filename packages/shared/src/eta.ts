/**
 * @module shared/eta
 * @requirement M2
 * @why  Deterministic distance-based ETA formula (ADR-005): road-adjusted Haversine
 *       distance plus dish prep time and a pickup/handoff buffer.
 * @failure-mode Throws RangeError on invalid coordinates or negative prep time.
 */

export const ETA_CONFIG = {
  earthRadiusKm: 6371,
  roadFactor: 1.3, // straight-line -> approximate urban road distance
  avgSpeedKmh: 25, // average urban delivery speed in Indian metros
  pickupBufferMinutes: 5, // rider pickup + handoff buffer
  defaultMaxRadiusKm: 20, // covers all 6 dataset metro spans (max road dist from centroid ~15.9 km)
} as const;

export interface GeoPoint {
  readonly lat: number;
  readonly lng: number;
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

function assertValidPoint(point: GeoPoint, label: string): void {
  if (
    !Number.isFinite(point.lat) ||
    !Number.isFinite(point.lng) ||
    point.lat < -90 ||
    point.lat > 90 ||
    point.lng < -180 ||
    point.lng > 180
  ) {
    throw new RangeError(`Invalid ${label} coordinates: (${point.lat}, ${point.lng})`);
  }
}

/**
 * Great-circle distance in km between two points.
 */
export function haversineKm(from: GeoPoint, to: GeoPoint): number {
  assertValidPoint(from, "from");
  assertValidPoint(to, "to");
  const dLat = toRadians(to.lat - from.lat);
  const dLng = toRadians(to.lng - from.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const a =
    sinLat * sinLat +
    Math.cos(toRadians(from.lat)) * Math.cos(toRadians(to.lat)) * sinLng * sinLng;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return ETA_CONFIG.earthRadiusKm * c;
}

/**
 * Estimated road distance in km (Haversine * roadFactor).
 */
export function estimateRoadDistanceKm(from: GeoPoint, to: GeoPoint): number {
  return haversineKm(from, to) * ETA_CONFIG.roadFactor;
}

export interface EtaBreakdown {
  readonly straightLineKm: number;
  readonly roadDistanceKm: number;
  readonly prepMinutes: number;
  readonly travelMinutes: number;
  readonly pickupBufferMinutes: number;
  readonly etaMinutes: number;
  readonly deliverable: boolean;
}

/**
 * Calculate ETA using prep time (use slowest item for multi-item carts) plus
 * road-adjusted travel time and pickup buffer.
 */
export function calculateEta(
  userLocation: GeoPoint,
  restaurantLocation: GeoPoint,
  prepMinutes: number,
  maxRadiusKm: number = ETA_CONFIG.defaultMaxRadiusKm,
): EtaBreakdown {
  if (!Number.isFinite(prepMinutes) || prepMinutes < 0) {
    throw new RangeError(`prepMinutes must be a non-negative finite number, got ${prepMinutes}`);
  }
  const straightLineKm = haversineKm(userLocation, restaurantLocation);
  const roadDistanceKm = straightLineKm * ETA_CONFIG.roadFactor;
  const travelMinutes = (roadDistanceKm / ETA_CONFIG.avgSpeedKmh) * 60;
  const etaMinutes = Math.ceil(prepMinutes + travelMinutes + ETA_CONFIG.pickupBufferMinutes);
  return {
    straightLineKm: Number(straightLineKm.toFixed(2)),
    roadDistanceKm: Number(roadDistanceKm.toFixed(2)),
    prepMinutes: Math.ceil(prepMinutes),
    travelMinutes: Math.ceil(travelMinutes),
    pickupBufferMinutes: ETA_CONFIG.pickupBufferMinutes,
    etaMinutes,
    deliverable: roadDistanceKm <= maxRadiusKm,
  };
}
