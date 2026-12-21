/**
 * @module policy/diet
 * @requirement M5 (diet guardrail)
 * @why  Implements the diet lattice veg ⊂ eggetarian ⊂ nonveg, with jain = veg && jainFriendly.
 *       Enforced in code so neither prompt injection nor foreign MCP clients can bypass it.
 * @failure-mode Fails CLOSED when dish dietClass (or jainFriendly for Jain users) is null/unknown.
 */

import type { Diet, DishDietClass } from "@twiggy/shared";
import type { PolicyViolation } from "./types.js";

/**
 * Pure lattice check for whether a dish satisfies the user's diet.
 */
export function isDishAllowedForDiet(
  diet: Diet,
  dietClass: DishDietClass | null,
  jainFriendly: boolean | null,
): boolean {
  // GUARDRAIL: Unknown dish diet metadata fails closed for every user.
  if (dietClass === null) return false;

  switch (diet) {
    case "nonveg":
      return dietClass === "veg" || dietClass === "egg" || dietClass === "nonveg";
    case "eggetarian":
      return dietClass === "veg" || dietClass === "egg";
    case "veg":
      return dietClass === "veg";
    case "jain":
      return dietClass === "veg" && jainFriendly === true;
    default:
      return false;
  }
}

export function checkDishDiet(
  diet: Diet,
  dish: { readonly id: string; readonly name: string; readonly dietClass: DishDietClass | null; readonly jainFriendly: boolean | null },
): PolicyViolation | null {
  if (isDishAllowedForDiet(diet, dish.dietClass, dish.jainFriendly)) {
    return null;
  }
  const actual =
    dish.dietClass === null
      ? "unknown diet"
      : diet === "jain" && dish.dietClass === "veg"
        ? "not Jain-friendly"
        : dish.dietClass;
  return {
    code: "DIET_VIOLATION",
    rule: "diet",
    dishId: dish.id,
    message: `"${dish.name}" (${actual}) does not match your ${diet} diet.`,
    hint: `Choose a ${diet}-compatible dish instead. Ask the user before suggesting alternatives outside their preference.`,
  };
}
