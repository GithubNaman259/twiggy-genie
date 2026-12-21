/**
 * @module shared/enums
 * @requirement M1, M2, M3, M5
 * @why  Single canonical source of domain enums, aliases, and error codes shared
 *       across REST, MCP, policy engine, and web BFF.
 * @failure-mode Unknown diet or city returns null so callers explicitly reject with 400.
 */

export const DIET_VALUES = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIET_VALUES)[number];

export const DISH_DIET_CLASSES = ["veg", "egg", "nonveg"] as const;
export type DishDietClass = (typeof DISH_DIET_CLASSES)[number];

export const DIET_ALIASES: Readonly<Record<string, Diet>> = {
  veg: "veg",
  vegetarian: "veg",
  jain: "jain",
  "jain-friendly": "jain",
  jain_friendly: "jain",
  eggetarian: "eggetarian",
  egg: "eggetarian",
  eggitarian: "eggetarian",
  nonveg: "nonveg",
  "non-veg": "nonveg",
  non_veg: "nonveg",
  "non vegetarian": "nonveg",
};

/**
 * Normalize a user-supplied diet string to the canonical Diet enum.
 * Returns null if unrecognized.
 */
export function normalizeDiet(raw: string): Diet | null {
  const key = raw.trim().toLowerCase();
  return DIET_ALIASES[key] ?? null;
}

/**
 * Common Indian city spelling aliases. Exact 6 dataset cities will be verified
 * against data/ on Day 1 and documented in docs/DATASET_NOTES.md.
 */
export const CITY_ALIASES: Readonly<Record<string, string>> = {
  bangalore: "Bengaluru",
  bengaluru: "Bengaluru",
  blr: "Bengaluru",
  bombay: "Mumbai",
  mumbai: "Mumbai",
  "new delhi": "Delhi",
  delhi: "Delhi",
  ncr: "Delhi",
  gurgaon: "Gurugram",
  gurugram: "Gurugram",
  hyderabad: "Hyderabad",
  hyd: "Hyderabad",
  pune: "Pune",
  chennai: "Chennai",
  madras: "Chennai",
  kolkata: "Kolkata",
  calcutta: "Kolkata",
};

/**
 * Normalize a city name (trim, lowercase alias lookup).
 * If not in the alias table, returns title-cased trimmed string so callers can
 * validate against the active dataset city list.
 */
export function normalizeCity(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, " ");
  if (cleaned.length === 0) return "";
  const alias = CITY_ALIASES[cleaned.toLowerCase()];
  if (alias) return alias;
  return cleaned.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * Normalize an allergen token to lowercase snake-free canonical form.
 */
export function normalizeAllergen(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s_-]+/g, " ");
}

export const ORDER_STATUSES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const CANCELLABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  "PLACED",
  "ACCEPTED",
]);

export const REQUIRED_ACK_CODES = ["OVER_BUDGET", "HIGH_VALUE"] as const;
export type RequiredAckCode = (typeof REQUIRED_ACK_CODES)[number];

export const ERROR_CODES = [
  "INVALID_INPUT",
  "UNAUTHORIZED",
  "NOT_FOUND",
  "RATE_LIMITED",
  "DIET_VIOLATION",
  "ALLERGEN_VIOLATION",
  "ALLERGEN_DATA_MISSING",
  "RESTAURANT_CLOSED",
  "DISH_UNAVAILABLE",
  "OUT_OF_DELIVERY_RADIUS",
  "CART_EMPTY",
  "CART_RESTAURANT_MISMATCH",
  "CART_CHANGED",
  "PRICE_CHANGED",
  "CONFIRMATION_INVALID",
  "CONFIRMATION_EXPIRED",
  "ACKNOWLEDGEMENT_REQUIRED",
  "CANNOT_CANCEL",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
