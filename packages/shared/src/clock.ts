/**
 * @module shared/clock
 * @requirement M2
 * @why  All "open now" and order-simulator logic takes an injected Clock so
 *       time-dependent behavior is deterministic and unit-testable.
 * @failure-mode Defaults to Asia/Kolkata (+05:30) for opening-hours checks.
 */

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

export function fixedClock(isoOrDate: string | Date): Clock {
  const fixed = isoOrDate instanceof Date ? isoOrDate.getTime() : Date.parse(isoOrDate);
  if (Number.isNaN(fixed)) {
    throw new RangeError(`Invalid fixedClock timestamp: ${String(isoOrDate)}`);
  }
  return {
    now: () => new Date(fixed),
  };
}

// India Standard Time is fixed UTC+05:30 with no daylight saving transitions.
const IST_OFFSET_MINUTES = 330;

/**
 * Returns minutes since midnight [0, 1439] in Asia/Kolkata for the given instant.
 */
export function getIstMinutesOfDay(date: Date): number {
  const utcMinutes = date.getUTCHours() * 60 + date.getUTCMinutes();
  return (utcMinutes + IST_OFFSET_MINUTES) % 1440;
}

/**
 * Parses "HH:MM" (24-hour) to minutes since midnight. Returns null if invalid.
 */
export function parseTimeHm(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/**
 * Checks whether a timestamp falls within [openTime, closeTime) in IST.
 * Handles overnight ranges (e.g. 18:00 -> 02:00).
 * 00:00 -> 00:00 is treated as 24-hour open.
 */
export function isWithinOpeningHours(
  now: Date,
  openTime: string,
  closeTime: string,
): boolean {
  const openMin = parseTimeHm(openTime);
  const closeMin = parseTimeHm(closeTime);
  if (openMin === null || closeMin === null) return false;
  if (openMin === closeMin) return true;
  const current = getIstMinutesOfDay(now);
  if (openMin < closeMin) {
    return current >= openMin && current < closeMin;
  }
  return current >= openMin || current < closeMin;
}
