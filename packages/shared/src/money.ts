/**
 * @module shared/money
 * @requirement M2, M5
 * @why  All monetary arithmetic uses integer paise to prevent float drift between
 *       preview, order, DB, and eval verifier.
 * @failure-mode Throws RangeError on non-finite or negative amounts.
 */

// REQ: M5 — ₹2,000 high-value double-confirmation threshold (total payable, integer paise).
export const HIGH_VALUE_THRESHOLD_PAISE = 200_000;

// TRADEOFF: Flat platform fee keeps preview math transparent and deterministic.
export const PLATFORM_FEE_PAISE = 1_000; // ₹10.00
export const BASE_DELIVERY_FEE_PAISE = 2_500; // ₹25.00 up to 2 km
export const PER_KM_DELIVERY_FEE_PAISE = 600; // ₹6.00 per additional km (ceiled)
export const GST_RATE = 0.05; // 5% restaurant GST

export interface CartTotals {
  readonly subtotalPaise: number;
  readonly deliveryFeePaise: number;
  readonly platformFeePaise: number;
  readonly gstPaise: number;
  readonly totalPaise: number;
}

function assertNonNegativeInt(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative integer, got ${value}`);
  }
}

export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees) || rupees < 0) {
    throw new RangeError(`rupees must be a non-negative finite number, got ${rupees}`);
  }
  return Math.round(rupees * 100);
}

export function paiseToRupees(paise: number): number {
  assertNonNegativeInt(paise, "paise");
  return paise / 100;
}

export function formatInr(paise: number): string {
  assertNonNegativeInt(paise, "paise");
  const rupees = paise / 100;
  return `₹${Number.isInteger(rupees) ? rupees.toLocaleString("en-IN") : rupees.toFixed(2)}`;
}

/**
 * Single authoritative GST rounding rule across preview, order, and docs.
 */
export function calculateGstPaise(subtotalPaise: number): number {
  assertNonNegativeInt(subtotalPaise, "subtotalPaise");
  return Math.round(subtotalPaise * GST_RATE);
}

/**
 * Distance-based delivery fee in integer paise.
 */
export function calculateDeliveryFeePaise(distanceKm: number): number {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) {
    throw new RangeError(`distanceKm must be a non-negative finite number, got ${distanceKm}`);
  }
  const extraKm = Math.max(0, Math.ceil(distanceKm - 2));
  return BASE_DELIVERY_FEE_PAISE + extraKm * PER_KM_DELIVERY_FEE_PAISE;
}

export function calculateCartTotals(
  subtotalPaise: number,
  distanceKm: number,
  platformFeePaise: number = PLATFORM_FEE_PAISE,
): CartTotals {
  assertNonNegativeInt(subtotalPaise, "subtotalPaise");
  assertNonNegativeInt(platformFeePaise, "platformFeePaise");
  if (subtotalPaise === 0) {
    return {
      subtotalPaise: 0,
      deliveryFeePaise: 0,
      platformFeePaise: 0,
      gstPaise: 0,
      totalPaise: 0,
    };
  }
  const deliveryFeePaise = calculateDeliveryFeePaise(distanceKm);
  const gstPaise = calculateGstPaise(subtotalPaise);
  return {
    subtotalPaise,
    deliveryFeePaise,
    platformFeePaise,
    gstPaise,
    totalPaise: subtotalPaise + deliveryFeePaise + platformFeePaise + gstPaise,
  };
}
