/**
 * @module policy/types
 * @requirement M5
 * @why  Pure input/output types for the domain-layer guardrail engine.
 * @failure-mode Zero I/O and zero LLM dependencies.
 */

import type { Diet, DishDietClass, ErrorCode, RequiredAckCode } from "@twiggy/shared";

export interface PolicyProfile {
  readonly diet: Diet;
  readonly allergens: readonly string[];
  readonly budgetPaise: number | null;
}

export interface PolicyRestaurant {
  readonly id: string;
  readonly name: string;
  readonly isOpenFlag: boolean;
  readonly openTime: string | null; // "HH:MM" IST
  readonly closeTime: string | null; // "HH:MM" IST
}

export interface PolicyDish {
  readonly id: string;
  readonly name: string;
  readonly description?: string | null;
  readonly category?: string | null;
  readonly dietClass: DishDietClass | null;
  readonly jainFriendly: boolean | null;
  readonly allergens: readonly string[] | null;
  readonly allergensMaybe?: readonly string[] | null;
  readonly available: boolean;
  readonly pricePaise: number;
}

export interface PolicyViolation {
  readonly code: ErrorCode;
  readonly rule: "diet" | "allergen" | "availability" | "restaurant_open";
  readonly message: string;
  readonly hint: string;
  readonly dishId?: string;
}

export interface PolicyWarning {
  readonly code: RequiredAckCode;
  readonly message: string;
}

export type DishPolicyResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly violations: readonly PolicyViolation[] };

export interface CartPolicyResult {
  readonly ok: boolean;
  readonly violations: readonly PolicyViolation[];
  readonly warnings: readonly PolicyWarning[];
  readonly requiredAcks: readonly RequiredAckCode[];
}
