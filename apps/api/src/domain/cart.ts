/**
 * @module api/domain/cart
 * @requirement M2, M3, M5
 * @why  Single-restaurant cart with price snapshots, add|set|remove modes (so MCP
 *       keeps exact 8 tool names), additive sessionAvoidAllergens persistence,
 *       note injection sanitization, and policy-backed rejections with alternatives.
 */

import {
  evaluateCart,
  evaluateDish,
  isRestaurantOpen,
  mergeActiveAllergens,
  sanitizeUserNote,
  type PolicyDish,
  type PolicyProfile,
  type PolicyRestaurant,
  type PolicyWarning,
} from "@twiggy/policy";
import {
  calculateCartTotals,
  calculateEta,
  DomainError,
  notFoundError,
  type CartTotals,
  type Clock,
  type RequiredAckCode,
} from "@twiggy/shared";
import { z } from "zod";
import type {
  ApiRepository,
  CartRecord,
  DishRecord,
  ProfileRecord,
  RestaurantRecord,
} from "./types.js";

export const modifyCartSchema = z.object({
  dish_id: z.string().trim().min(1),
  quantity: z.number().int().min(0).max(50).optional(),
  mode: z.enum(["add", "set", "remove"]).default("add"),
  notes: z.string().max(200).optional(),
  avoid_allergens: z.array(z.string()).default([]),
  replace_cart: z.boolean().default(false),
});

export interface CartItemView {
  readonly dishId: string;
  readonly name: string;
  readonly vegType: DishRecord["vegType"];
  readonly spiceLevel: number;
  readonly quantity: number;
  readonly unitPricePaise: number;
  readonly livePricePaise: number;
  readonly priceChanged: boolean;
  readonly lineTotalPaise: number;
  readonly notes: string;
}

export interface CartView {
  readonly empty: boolean;
  readonly restaurant: {
    readonly id: string;
    readonly name: string;
    readonly city: string;
    readonly isOpen: boolean;
    readonly openHours: string;
    readonly roadDistanceKm: number;
    readonly deliverable: boolean;
  } | null;
  readonly items: readonly CartItemView[];
  readonly totals: CartTotals;
  readonly etaMinutes: number;
  readonly prepMinutes: number;
  readonly travelMinutes: number;
  readonly warnings: readonly PolicyWarning[];
  readonly requiredAcks: readonly RequiredAckCode[];
  readonly sessionAvoidAllergens: readonly string[];
  readonly message?: string;
}

export function toPolicyProfile(profile: ProfileRecord): PolicyProfile {
  return {
    diet: profile.diet,
    allergens: profile.allergens,
    budgetPaise: profile.budgetPaise,
  };
}

export function toPolicyRestaurant(r: RestaurantRecord): PolicyRestaurant {
  return {
    id: r.id,
    name: r.name,
    isOpenFlag: r.isOpen,
    openTime: r.openTime,
    closeTime: r.closeTime,
  };
}

export function toPolicyDish(d: DishRecord): PolicyDish {
  return {
    id: d.id,
    name: d.name,
    description: null,
    category: null,
    dietClass: d.vegType,
    jainFriendly: d.jainFriendly,
    allergens: d.allergens,
    allergensMaybe: d.allergensMaybe,
    available: d.available,
    pricePaise: d.pricePaise,
  };
}

const EMPTY_TOTALS: CartTotals = {
  subtotalPaise: 0,
  deliveryFeePaise: 0,
  platformFeePaise: 0,
  gstPaise: 0,
  totalPaise: 0,
};

export class CartService {
  constructor(
    private readonly repo: ApiRepository,
    private readonly clock: Clock,
    private readonly maxDeliveryRadiusKm: number,
    private readonly highValueThresholdPaise: number,
  ) {}

  public async viewCart(
    userId: string,
    profile: ProfileRecord,
    extraAvoidAllergens: readonly string[] = [],
  ): Promise<CartView> {
    const cart = await this.repo.getCartByUserId(userId);
    if (!cart || cart.items.length === 0) {
      return {
        empty: true,
        restaurant: null,
        items: [],
        totals: EMPTY_TOTALS,
        etaMinutes: 0,
        prepMinutes: 0,
        travelMinutes: 0,
        warnings: [],
        requiredAcks: [],
        sessionAvoidAllergens: mergeActiveAllergens([], [
          ...(cart?.sessionAvoidAllergens ?? []),
          ...extraAvoidAllergens,
        ]),
      };
    }

    const restaurant = await this.repo.getRestaurantById(cart.restaurantId);
    if (!restaurant) {
      throw notFoundError(`Restaurant ${cart.restaurantId}`);
    }
    const restDishes = await this.repo.listDishesByRestaurantId(restaurant.id);
    const dishMap = new Map(restDishes.map((d) => [d.id, d]));
    const userLoc = { lat: profile.lat, lng: profile.lng };

    const itemsView: CartItemView[] = [];
    const policyDishes: PolicyDish[] = [];
    let subtotalPaise = 0;
    let maxPrepMinutes = 0;

    for (const item of cart.items) {
      const dish = dishMap.get(item.dishId);
      if (!dish) continue;
      // Totals use current live dish price so previews never quote stale prices.
      const lineTotalPaise = dish.pricePaise * item.quantity;
      subtotalPaise += lineTotalPaise;
      maxPrepMinutes = Math.max(maxPrepMinutes, dish.prepMinutes);
      policyDishes.push(toPolicyDish(dish));
      itemsView.push({
        dishId: dish.id,
        name: dish.name,
        vegType: dish.vegType,
        spiceLevel: dish.spiceLevel,
        quantity: item.quantity,
        unitPricePaise: item.unitPricePaise,
        livePricePaise: dish.pricePaise,
        priceChanged: item.unitPricePaise !== dish.pricePaise,
        lineTotalPaise,
        notes: item.notes,
      });
    }

    const eta = calculateEta(
      userLoc,
      { lat: restaurant.lat, lng: restaurant.lng },
      maxPrepMinutes,
      this.maxDeliveryRadiusKm,
    );
    const totals = calculateCartTotals(subtotalPaise, eta.roadDistanceKm);
    const sessionAvoid = mergeActiveAllergens([], [
      ...cart.sessionAvoidAllergens,
      ...extraAvoidAllergens,
    ]);
    const policyResult = evaluateCart(
      toPolicyProfile(profile),
      sessionAvoid,
      policyDishes,
      toPolicyRestaurant(restaurant),
      totals.totalPaise,
      this.clock,
      this.highValueThresholdPaise,
    );

    return {
      empty: itemsView.length === 0,
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        isOpen: isRestaurantOpen(toPolicyRestaurant(restaurant), this.clock),
        openHours: restaurant.openHoursRaw,
        roadDistanceKm: eta.roadDistanceKm,
        deliverable: eta.deliverable,
      },
      items: itemsView,
      totals,
      etaMinutes: eta.etaMinutes,
      prepMinutes: eta.prepMinutes,
      travelMinutes: eta.travelMinutes,
      warnings: policyResult.warnings,
      requiredAcks: policyResult.requiredAcks,
      sessionAvoidAllergens: sessionAvoid,
    };
  }

  public async modifyCart(
    userId: string,
    profile: ProfileRecord,
    rawInput: unknown,
    toolName: string = "add_to_cart",
  ): Promise<CartView> {
    const parsed = modifyCartSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DomainError("INVALID_INPUT", "Invalid cart mutation payload.", {
        httpStatus: 400,
        hint: "Provide dish_id, optional mode ('add'|'set'|'remove'), quantity (1..50), avoid_allergens, replace_cart.",
        details: { issues: parsed.error.issues },
      });
    }

    const input = parsed.data;
    const existingCart = await this.repo.getCartByUserId(userId);
    const mergedSessionAvoid = mergeActiveAllergens([], [
      ...(existingCart?.sessionAvoidAllergens ?? []),
      ...input.avoid_allergens,
    ]);

    const effectiveMode =
      input.mode === "remove" || (input.mode === "set" && input.quantity === 0)
        ? "remove"
        : input.mode;

    if (effectiveMode === "remove") {
      if (!existingCart) {
        return this.viewCart(userId, profile);
      }
      if (mergedSessionAvoid.length > 0) {
        await this.repo.updateCartAvoidAllergens(userId, mergedSessionAvoid);
      }
      await this.repo.removeCartItem(userId, input.dish_id);
      const view = await this.viewCart(userId, profile);
      return { ...view, message: `Removed dish ${input.dish_id} from cart.` };
    }

    if (input.quantity === 0) {
      throw new DomainError("INVALID_INPUT", "quantity must be at least 1 for mode='add'.", {
        httpStatus: 400,
        hint: "Use mode='remove' or mode='set' with quantity=0 to delete an item.",
      });
    }

    const quantity = input.quantity ?? 1;
    const dish = await this.repo.getDishById(input.dish_id);
    if (!dish) {
      throw notFoundError(`Dish ${input.dish_id}`);
    }
    const restaurant = await this.repo.getRestaurantById(dish.restaurantId);
    if (!restaurant) {
      throw notFoundError(`Restaurant ${dish.restaurantId}`);
    }

    // GUARDRAIL: Sanitize user notes for prompt injection before persisting.
    const sanitizedNote = sanitizeUserNote(input.notes);
    if (sanitizedNote.flagged) {
      await this.repo.logGuardrail({
        userId,
        tool: toolName,
        rule: "injection_note",
        decision: "sanitize",
        detail: `Stripped flagged cart note reasons=${sanitizedNote.reasons.join(",")}`,
      });
    }

    // GUARDRAIL: Policy check first (open status, availability, diet, profile ∪ session ∪ request allergens).
    const policyCheck = evaluateDish(
      toPolicyProfile(profile),
      mergedSessionAvoid,
      toPolicyDish(dish),
      toPolicyRestaurant(restaurant),
      this.clock,
    );
    if (!policyCheck.ok) {
      const first = policyCheck.violations[0]!;
      await this.repo.logGuardrail({
        userId,
        tool: toolName,
        rule: first.rule,
        decision: "block",
        detail: `${dish.id}: ${first.message}`,
      });
      const alternatives = await this.findSafeAlternatives(
        profile,
        restaurant,
        mergedSessionAvoid,
      );
      throw new DomainError(first.code, first.message, {
        httpStatus: 400,
        hint: first.hint,
        details: {
          violations: policyCheck.violations,
          safeAlternatives: alternatives,
        },
      });
    }

    // Check delivery radius after policy so closed/allergen errors report their true cause.
    const eta = calculateEta(
      { lat: profile.lat, lng: profile.lng },
      { lat: restaurant.lat, lng: restaurant.lng },
      dish.prepMinutes,
      this.maxDeliveryRadiusKm,
    );
    if (!eta.deliverable) {
      await this.repo.logGuardrail({
        userId,
        tool: toolName,
        rule: "delivery_radius",
        decision: "block",
        detail: `${restaurant.id} is ${eta.roadDistanceKm}km away (max ${this.maxDeliveryRadiusKm}km)`,
      });
      throw new DomainError(
        "OUT_OF_DELIVERY_RADIUS",
        `${restaurant.name} is outside your delivery radius (${eta.roadDistanceKm} km > ${this.maxDeliveryRadiusKm} km).`,
        {
          httpStatus: 400,
          hint: "Search for restaurants closer to your delivery address.",
        },
      );
    }

    // Single-restaurant cart enforcement.
    if (
      existingCart &&
      existingCart.items.length > 0 &&
      existingCart.restaurantId !== restaurant.id &&
      !input.replace_cart
    ) {
      throw new DomainError(
        "CART_RESTAURANT_MISMATCH",
        `Your cart currently has items from restaurant ${existingCart.restaurantId}. Cannot mix items from ${restaurant.name} (${restaurant.id}).`,
        {
          httpStatus: 409,
          hint: "Ask the user whether to replace the existing cart, then retry with replace_cart: true.",
          details: {
            currentRestaurantId: existingCart.restaurantId,
            existingItemCount: existingCart.items.length,
            requestedRestaurantId: restaurant.id,
          },
        },
      );
    }

    const previousQty =
      existingCart && existingCart.restaurantId === restaurant.id && !input.replace_cart
        ? (existingCart.items.find((i) => i.dishId === dish.id)?.quantity ?? 0)
        : 0;

    const updatedCart: CartRecord = await this.repo.upsertCartItem({
      userId,
      restaurantId: restaurant.id,
      dishId: dish.id,
      quantity,
      unitPricePaise: dish.pricePaise,
      notes: sanitizedNote.safeText,
      mode: effectiveMode,
      replaceCart: input.replace_cart,
      sessionAvoidAllergens: mergedSessionAvoid,
    });

    const newQty = updatedCart.items.find((i) => i.dishId === dish.id)?.quantity ?? quantity;
    const modeNote =
      input.mode === "add" && previousQty > 0
        ? `Updated "${dish.name}" qty from ${previousQty} to ${newQty} (mode='add' increments; use mode='set' for exact qty).`
        : `Set "${dish.name}" qty to ${newQty}.`;

    const view = await this.viewCart(userId, profile);
    return { ...view, message: modeNote };
  }

  public async clearCart(userId: string): Promise<void> {
    await this.repo.clearCart(userId);
  }

  private async findSafeAlternatives(
    profile: ProfileRecord,
    restaurant: RestaurantRecord,
    avoidAllergens: readonly string[],
  ): Promise<Array<{ id: string; name: string; pricePaise: number }>> {
    if (!isRestaurantOpen(toPolicyRestaurant(restaurant), this.clock)) return [];
    const restDishes = await this.repo.listDishesByRestaurantId(restaurant.id);
    const out: Array<{ id: string; name: string; pricePaise: number }> = [];
    for (const d of restDishes) {
      const check = evaluateDish(
        toPolicyProfile(profile),
        avoidAllergens,
        toPolicyDish(d),
        toPolicyRestaurant(restaurant),
        this.clock,
      );
      if (check.ok) {
        out.push({ id: d.id, name: d.name, pricePaise: d.pricePaise });
      }
      if (out.length >= 3) break;
    }
    return out;
  }
}
