/**
 * @module shared/hash
 * @requirement M3, M5
 * @why  Binds a confirmation ID to the exact cart, prices, fees, totals,
 *       policy-relevant profile state, and required acknowledgements (ADR-002).
 * @failure-mode Any drift in items, price, address, diet, allergens, budget, or
 *               requiredAcks produces a different SHA-256 hash and invalidates
 *               stale confirmations.
 */

import { createHash } from "node:crypto";
import type { Diet, RequiredAckCode } from "./enums.js";
import type { CartTotals } from "./money.js";

export interface CartHashItem {
  readonly dishId: string;
  readonly quantity: number;
  readonly unitPricePaise: number;
  readonly notes: string | null;
}

export interface CartHashInput {
  readonly restaurantId: string;
  readonly items: readonly CartHashItem[];
  readonly totals: CartTotals;
  readonly profile: {
    readonly diet: Diet;
    readonly allergens: readonly string[];
    readonly budgetPaise: number | null;
    readonly lat: number;
    readonly lng: number;
  };
  readonly requiredAcks: readonly RequiredAckCode[];
  readonly sessionAvoidAllergens: readonly string[];
}

/**
 * Deterministic SHA-256 hex digest of a previewed cart snapshot.
 */
export function computeCartHash(input: CartHashInput): string {
  const canonical = {
    restaurantId: input.restaurantId,
    items: [...input.items]
      .map((item) => ({
        dishId: item.dishId,
        quantity: item.quantity,
        unitPricePaise: item.unitPricePaise,
        notes: item.notes?.trim() ?? "",
      }))
      .sort((a, b) => a.dishId.localeCompare(b.dishId) || a.notes.localeCompare(b.notes)),
    totals: {
      subtotalPaise: input.totals.subtotalPaise,
      deliveryFeePaise: input.totals.deliveryFeePaise,
      platformFeePaise: input.totals.platformFeePaise,
      gstPaise: input.totals.gstPaise,
      totalPaise: input.totals.totalPaise,
    },
    profile: {
      diet: input.profile.diet,
      allergens: [...new Set(input.profile.allergens.map((a) => a.trim().toLowerCase()))].sort(),
      budgetPaise: input.profile.budgetPaise,
      lat: Number(input.profile.lat.toFixed(5)),
      lng: Number(input.profile.lng.toFixed(5)),
    },
    requiredAcks: [...new Set(input.requiredAcks)].sort(),
    sessionAvoidAllergens: [
      ...new Set(input.sessionAvoidAllergens.map((a) => a.trim().toLowerCase())),
    ].sort(),
  };

  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
