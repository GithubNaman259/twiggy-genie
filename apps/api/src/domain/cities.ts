/**
 * @module api/domain/cities
 * @requirement M1, M2
 * @why  Deterministic city centroids computed from the audited official dataset
 *       (docs/DATASET_NOTES.md) for /api/eval/token users who provide only a city.
 */

import { normalizeCity, type GeoPoint } from "@twiggy/shared";

export const DATASET_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Pune",
  "Chennai",
] as const;

export type DatasetCity = (typeof DATASET_CITIES)[number];

export const CITY_CENTROIDS: Readonly<Record<DatasetCity, GeoPoint>> = {
  Bengaluru: { lat: 12.96801, lng: 77.5871 },
  Mumbai: { lat: 19.05897, lng: 72.87822 },
  Delhi: { lat: 28.62248, lng: 77.21457 },
  Hyderabad: { lat: 17.38923, lng: 78.48036 },
  Pune: { lat: 18.51159, lng: 73.87447 },
  Chennai: { lat: 13.06893, lng: 80.27467 },
};

export function resolveDatasetCity(rawCity: string): DatasetCity | null {
  const normalized = normalizeCity(rawCity);
  return (DATASET_CITIES as readonly string[]).includes(normalized)
    ? (normalized as DatasetCity)
    : null;
}
