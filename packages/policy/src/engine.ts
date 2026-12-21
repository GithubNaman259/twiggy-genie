/**
 * @module policy/engine
 * @requirement M2, M5
 * @why  Single domain entry point combining diet, allergen, open-now, availability,
 *       budget, and ₹2,000 high-value guardrails.
 * @failure-mode Accumulates ALL violations and ALL required acknowledgements so
 *               neither OVER_BUDGET nor HIGH_VALUE ever masks the other.
 */

import {
  formatInr,
  HIGH_VALUE_THRESHOLD_PAISE,
  isWithinOpeningHours,
  type Clock,
  type RequiredAckCode,
} from "@twiggy/shared";
import { checkDishAllergens, mergeActiveAllergens } from "./allergens.js";
import { checkDishDiet } from "./diet.js";
import type {
  CartPolicyResult,
  DishPolicyResult,
  PolicyDish,
  PolicyProfile,
  PolicyRestaurant,
  PolicyViolation,
  PolicyWarning,
} from "./types.js";

/**
 * Checks whether a restaurant is open right now according to flag + IST hours.
 */
export function isRestaurantOpen(restaurant: PolicyRestaurant, clock: Clock): boolean {
  if (!restaurant.isOpenFlag) return false;
  if (restaurant.openTime && restaurant.closeTime) {
    return isWithinOpeningHours(clock.now(), restaurant.openTime, restaurant.closeTime);
  }
  return true;
}

/**
 * Evaluates a single dish addition against open status, availability, diet, and allergens.
 */
export function evaluateDish(
  profile: PolicyProfile,
  avoidAllergens: readonly string[],
  dish: PolicyDish,
  restaurant: PolicyRestaurant,
  clock: Clock,
): DishPolicyResult {
  const violations: PolicyViolation[] = [];

  if (!isRestaurantOpen(restaurant, clock)) {
    violations.push({
      code: "RESTAURANT_CLOSED",
      rule: "restaurant_open",
      message: `${restaurant.name} is currently closed.`,
      hint: "Search for open restaurants instead (open_now=true).",
    });
  }

  if (!dish.available) {
    violations.push({
      code: "DISH_UNAVAILABLE",
      rule: "availability",
      dishId: dish.id,
      message: `"${dish.name}" is currently unavailable.`,
      hint: "Choose another available dish from the menu.",
    });
  }

  const dietViolation = checkDishDiet(profile.diet, dish);
  if (dietViolation) violations.push(dietViolation);

  const activeAllergens = mergeActiveAllergens(profile.allergens, avoidAllergens);
  const allergenViolation = checkDishAllergens(activeAllergens, dish);
  if (allergenViolation) violations.push(allergenViolation);

  if (violations.length > 0) {
    return { ok: false, violations };
  }
  return { ok: true };
}

/**
 * Re-evaluates an entire cart (at preview_order and place_order for TOCTOU safety).
 * Also computes OVER_BUDGET and HIGH_VALUE warnings and accumulates requiredAcks.
 */
export function evaluateCart(
  profile: PolicyProfile,
  sessionAvoidAllergens: readonly string[],
  items: readonly PolicyDish[],
  restaurant: PolicyRestaurant,
  totalPayablePaise: number,
  clock: Clock,
  highValueThresholdPaise: number = HIGH_VALUE_THRESHOLD_PAISE,
): CartPolicyResult {
  const violations: PolicyViolation[] = [];
  const warnings: PolicyWarning[] = [];
  const requiredAcks = new Set<RequiredAckCode>();

  if (!isRestaurantOpen(restaurant, clock)) {
    violations.push({
      code: "RESTAURANT_CLOSED",
      rule: "restaurant_open",
      message: `${restaurant.name} is currently closed.`,
      hint: "Order from an open restaurant instead.",
    });
  }

  const activeAllergens = mergeActiveAllergens(profile.allergens, sessionAvoidAllergens);

  for (const dish of items) {
    if (!dish.available) {
      violations.push({
        code: "DISH_UNAVAILABLE",
        rule: "availability",
        dishId: dish.id,
        message: `"${dish.name}" is currently unavailable.`,
        hint: "Remove the unavailable dish from the cart and preview again.",
      });
    }
    const dietViolation = checkDishDiet(profile.diet, dish);
    if (dietViolation) violations.push(dietViolation);
    const allergenViolation = checkDishAllergens(activeAllergens, dish);
    if (allergenViolation) violations.push(allergenViolation);
  }

  // GUARDRAIL: Evaluate budget and ₹2,000 threshold against total payable (ADR-003).
  if (profile.budgetPaise !== null && totalPayablePaise > profile.budgetPaise) {
    requiredAcks.add("OVER_BUDGET");
    warnings.push({
      code: "OVER_BUDGET",
      message: `Total payable (${formatInr(totalPayablePaise)}) exceeds your budget (${formatInr(profile.budgetPaise)}).`,
    });
  }

  if (totalPayablePaise > highValueThresholdPaise) {
    requiredAcks.add("HIGH_VALUE");
    warnings.push({
      code: "HIGH_VALUE",
      message: `High-value order (${formatInr(totalPayablePaise)} exceeds ${formatInr(highValueThresholdPaise)}). Explicit second confirmation required.`,
    });
  }

  return {
    ok: violations.length === 0,
    violations,
    warnings,
    requiredAcks: [...requiredAcks].sort(),
  };
}
