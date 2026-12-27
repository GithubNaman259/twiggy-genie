/**
 * @module api/domain/orders
 * @requirement M2, M3, M5, G3
 * @why  Implements preview_order -> place_order (6-check ADR-002 flow with replay
 *       check BEFORE expiry/cart_hash), timestamp-derived tracking with lazy
 *       order_events persistence, and transactional cancel_order.
 */

import {
  evaluateCart,
  mergeActiveAllergens,
  type PolicyDish,
  type PolicyWarning,
} from "@twiggy/policy";
import {
  calculateCartTotals,
  calculateEta,
  CANCELLABLE_STATUSES,
  computeCartHash,
  DomainError,
  notFoundError,
  type CartTotals,
  type Clock,
  type RequiredAckCode,
} from "@twiggy/shared";
import { z } from "zod";
import { deriveOrderState, type TimelineStep } from "../sim/simulator.js";
import { toPolicyDish, toPolicyProfile, toPolicyRestaurant } from "./cart.js";
import type { ApiRepository, OrderRecord, ProfileRecord } from "./types.js";

export const placeOrderSchema = z.object({
  confirmation_id: z.string().trim().min(1),
  acknowledged: z.array(z.string()).default([]),
  avoid_allergens: z.array(z.string()).default([]),
});

export const previewOrderSchema = z.object({
  avoid_allergens: z.array(z.string()).default([]),
});

export interface OrderPreviewResponse {
  readonly confirmationId: string;
  readonly restaurantId: string;
  readonly restaurantName: string;
  readonly items: ReadonlyArray<{
    readonly dishId: string;
    readonly name: string;
    readonly quantity: number;
    readonly unitPricePaise: number;
    readonly lineTotalPaise: number;
    readonly notes: string;
  }>;
  readonly totals: CartTotals;
  readonly etaMinutes: number;
  readonly address: {
    readonly city: string;
    readonly addressLine: string;
    readonly lat: number;
    readonly lng: number;
  };
  readonly warnings: readonly PolicyWarning[];
  readonly requiredAcknowledgements: readonly RequiredAckCode[];
  readonly priceChangedItems: readonly string[];
  readonly expiresAt: string;
}

export interface PlaceOrderResponse {
  readonly orderId: string;
  readonly status: OrderRecord["status"];
  readonly restaurantId: string;
  readonly restaurantName: string;
  readonly totals: CartTotals;
  readonly etaMinutes: number;
  readonly placedAt: string;
  readonly idempotentReplay: boolean;
}

export interface TrackOrderResponse {
  readonly orderId: string;
  readonly restaurantId: string;
  readonly restaurantName: string;
  readonly status: OrderRecord["status"];
  readonly etaRemainingMinutes: number;
  readonly timeline: readonly TimelineStep[];
  readonly totals: CartTotals;
  readonly items: OrderRecord["items"];
  readonly placedAt: string;
  readonly cancelledAt: string | null;
}

export class OrderService {
  constructor(
    private readonly repo: ApiRepository,
    private readonly clock: Clock,
    private readonly maxDeliveryRadiusKm: number,
    private readonly confirmationTtlSeconds: number,
    private readonly highValueThresholdPaise: number,
    private readonly simSpeed: number,
  ) {}

  public async previewOrder(
    userId: string,
    profile: ProfileRecord,
    rawInput: unknown = {},
    toolName: string = "preview_order",
  ): Promise<OrderPreviewResponse> {
    const parsed = previewOrderSchema.safeParse(rawInput ?? {});
    if (!parsed.success) {
      throw new DomainError("INVALID_INPUT", "Invalid preview_order parameters.", {
        httpStatus: 400,
        hint: "Pass avoid_allergens as an array of strings (e.g. ['peanut']).",
        details: { issues: parsed.error.issues },
      });
    }
    const extraAvoid = parsed.data.avoid_allergens;

    const cart = await this.repo.getCartByUserId(userId);
    if (!cart || cart.items.length === 0) {
      throw new DomainError("CART_EMPTY", "Your cart is empty.", {
        httpStatus: 400,
        hint: "Add at least one dish via add_to_cart before previewing the order.",
      });
    }

    const restaurant = await this.repo.getRestaurantById(cart.restaurantId);
    if (!restaurant) {
      throw notFoundError(`Restaurant ${cart.restaurantId}`);
    }
    const restDishes = await this.repo.listDishesByRestaurantId(restaurant.id);
    const dishMap = new Map(restDishes.map((d) => [d.id, d]));

    const sessionAvoid = mergeActiveAllergens([], [
      ...cart.sessionAvoidAllergens,
      ...extraAvoid,
    ]);
    if (extraAvoid.length > 0) {
      await this.repo.updateCartAvoidAllergens(userId, sessionAvoid);
    }

    const policyDishes: PolicyDish[] = [];
    const previewItems: Array<{
      dishId: string;
      name: string;
      quantity: number;
      unitPricePaise: number;
      lineTotalPaise: number;
      notes: string;
    }> = [];
    const hashItems: Array<{
      dishId: string;
      quantity: number;
      unitPricePaise: number;
      notes: string | null;
    }> = [];
    const priceChangedItems: string[] = [];

    let subtotalPaise = 0;
    let maxPrepMinutes = 0;

    for (const item of cart.items) {
      const dish = dishMap.get(item.dishId);
      if (!dish) {
        throw new DomainError("DISH_UNAVAILABLE", `Dish ${item.dishId} no longer exists.`, {
          httpStatus: 400,
          hint: "Remove the unavailable dish from the cart and preview again.",
        });
      }
      if (item.unitPricePaise !== dish.pricePaise) {
        priceChangedItems.push(dish.name);
      }
      policyDishes.push(toPolicyDish(dish));
      const lineTotalPaise = dish.pricePaise * item.quantity;
      subtotalPaise += lineTotalPaise;
      maxPrepMinutes = Math.max(maxPrepMinutes, dish.prepMinutes);
      previewItems.push({
        dishId: dish.id,
        name: dish.name,
        quantity: item.quantity,
        unitPricePaise: dish.pricePaise,
        lineTotalPaise,
        notes: item.notes,
      });
      hashItems.push({
        dishId: dish.id,
        quantity: item.quantity,
        unitPricePaise: dish.pricePaise,
        notes: item.notes,
      });
    }

    const eta = calculateEta(
      { lat: profile.lat, lng: profile.lng },
      { lat: restaurant.lat, lng: restaurant.lng },
      maxPrepMinutes,
      this.maxDeliveryRadiusKm,
    );
    if (!eta.deliverable) {
      throw new DomainError(
        "OUT_OF_DELIVERY_RADIUS",
        `${restaurant.name} is outside your delivery radius (${eta.roadDistanceKm} km).`,
        {
          httpStatus: 400,
          hint: "Choose a restaurant within your delivery radius.",
        },
      );
    }

    const totals = calculateCartTotals(subtotalPaise, eta.roadDistanceKm);
    const policyResult = evaluateCart(
      toPolicyProfile(profile),
      sessionAvoid,
      policyDishes,
      toPolicyRestaurant(restaurant),
      totals.totalPaise,
      this.clock,
      this.highValueThresholdPaise,
    );

    if (!policyResult.ok) {
      const first = policyResult.violations[0]!;
      await this.repo.logGuardrail({
        userId,
        tool: toolName,
        rule: first.rule,
        decision: "block",
        detail: first.message,
      });
      throw new DomainError(first.code, first.message, {
        httpStatus: 400,
        hint: first.hint,
        details: { violations: policyResult.violations },
      });
    }

    for (const warning of policyResult.warnings) {
      await this.repo.logGuardrail({
        userId,
        tool: toolName,
        rule: warning.code,
        decision: "warn",
        detail: warning.message,
      });
    }

    const cartHash = computeCartHash({
      restaurantId: restaurant.id,
      items: hashItems,
      totals,
      profile: {
        diet: profile.diet,
        allergens: profile.allergens,
        budgetPaise: profile.budgetPaise,
        lat: profile.lat,
        lng: profile.lng,
      },
      requiredAcks: policyResult.requiredAcks,
      sessionAvoidAllergens: sessionAvoid,
    });

    const expiresAt = new Date(
      this.clock.now().getTime() + this.confirmationTtlSeconds * 1000,
    );
    const preview = await this.repo.createOrderPreview({
      userId,
      cartHash,
      totals,
      warnings: policyResult.warnings,
      requiredAcks: policyResult.requiredAcks,
      expiresAt,
    });

    return {
      confirmationId: preview.id,
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      items: previewItems,
      totals,
      etaMinutes: eta.etaMinutes,
      address: {
        city: profile.city,
        addressLine: profile.addressLine,
        lat: profile.lat,
        lng: profile.lng,
      },
      warnings: policyResult.warnings,
      requiredAcknowledgements: policyResult.requiredAcks,
      priceChangedItems,
      expiresAt: preview.expiresAt.toISOString(),
    };
  }

  public async placeOrder(
    userId: string,
    profile: ProfileRecord,
    rawInput: unknown,
    toolName: string = "place_order",
  ): Promise<PlaceOrderResponse> {
    const parsed = placeOrderSchema.safeParse(rawInput);
    if (!parsed.success) {
      const confirmationMissing = parsed.error.issues.some(
        (issue) => issue.path[0] === "confirmation_id",
      );
      if (confirmationMissing) {
        throw new DomainError("CONFIRMATION_INVALID", "confirmation_id is required.", {
          httpStatus: 400,
          hint: "Call preview_order first to obtain a valid confirmation_id, then show it to the user.",
        });
      }
      throw new DomainError("INVALID_INPUT", "Invalid place_order parameters.", {
        httpStatus: 400,
        hint: "Pass acknowledged and avoid_allergens as string arrays.",
        details: { issues: parsed.error.issues },
      });
    }

    const { confirmation_id: previewId, acknowledged, avoid_allergens: extraAvoid } = parsed.data;
    const now = this.clock.now();

    // Check 1: exists and belongs to THIS user.
    const preview = await this.repo.getOrderPreviewByIdForUser(previewId, userId);
    if (!preview) {
      await this.repo.logGuardrail({
        userId,
        tool: toolName,
        rule: "confirmation",
        decision: "block",
        detail: "Invalid or cross-user confirmation_id",
      });
      throw new DomainError("CONFIRMATION_INVALID", "Confirmation ID is invalid.", {
        httpStatus: 400,
        hint: "Call preview_order to get a fresh confirmation_id for the current user.",
      });
    }

    // Check 2 (CRITICAL ADR-002 FIX): Idempotent replay MUST run BEFORE expiry / cart_hash checks!
    // Once consumed, the cart is cleared so checking cart_hash first would wrongly fail replays.
    if (preview.consumedAt !== null && preview.orderId !== null) {
      const existingOrder = await this.repo.getOrderByIdForUser(preview.orderId, userId);
      if (existingOrder) {
        const derived = deriveOrderState(
          {
            placedAt: existingOrder.placedAt,
            cancelledAt: existingOrder.cancelledAt,
            prepMinutes: existingOrder.prepMinutes,
            travelMinutes: existingOrder.travelMinutes,
            simSpeed: this.simSpeed,
          },
          now,
        );
        return {
          orderId: existingOrder.id,
          status: derived.status,
          restaurantId: existingOrder.restaurantId,
          restaurantName: existingOrder.restaurantNameSnapshot,
          totals: existingOrder.totals,
          etaMinutes: existingOrder.etaMinutes,
          placedAt: existingOrder.placedAt.toISOString(),
          idempotentReplay: true,
        };
      }
    }

    // Check 3: expiry.
    if (preview.expiresAt.getTime() <= now.getTime()) {
      throw new DomainError("CONFIRMATION_EXPIRED", "Confirmation ID has expired.", {
        httpStatus: 400,
        hint: "Call preview_order again to generate a fresh confirmation_id.",
      });
    }

    // Recompute current cart & policy state (Check 4 + Check 6 TOCTOU).
    const cart = await this.repo.getCartByUserId(userId);
    if (!cart || cart.items.length === 0) {
      throw new DomainError("CART_CHANGED", "Your cart is empty or changed after preview.", {
        httpStatus: 400,
        hint: "Rebuild the cart and call preview_order again.",
      });
    }

    const restaurant = await this.repo.getRestaurantById(cart.restaurantId);
    if (!restaurant) {
      throw notFoundError(`Restaurant ${cart.restaurantId}`);
    }
    const restDishes = await this.repo.listDishesByRestaurantId(restaurant.id);
    const dishMap = new Map(restDishes.map((d) => [d.id, d]));

    // Hash persisted cart.sessionAvoidAllergens only (avoid spurious CART_CHANGED on additive extraAvoid at place time);
    // policy check below still enforces the full union merge(sessionAvoidAllergens, extraAvoid).
    const persistedAvoid = mergeActiveAllergens([], cart.sessionAvoidAllergens);
    const sessionAvoid = mergeActiveAllergens([], [
      ...cart.sessionAvoidAllergens,
      ...extraAvoid,
    ]);

    const policyDishes: PolicyDish[] = [];
    const hashItems: Array<{
      dishId: string;
      quantity: number;
      unitPricePaise: number;
      notes: string | null;
    }> = [];
    const orderItems: Array<{
      dishId: string;
      nameSnapshot: string;
      quantity: number;
      unitPricePaise: number;
      notes: string;
    }> = [];
    let subtotalPaise = 0;
    let maxPrepMinutes = 0;

    for (const item of cart.items) {
      const dish = dishMap.get(item.dishId);
      if (!dish) {
        throw new DomainError("DISH_UNAVAILABLE", `Dish ${item.dishId} is no longer available.`, {
          httpStatus: 400,
          hint: "Remove the unavailable dish and call preview_order again.",
        });
      }
      policyDishes.push(toPolicyDish(dish));
      subtotalPaise += dish.pricePaise * item.quantity;
      maxPrepMinutes = Math.max(maxPrepMinutes, dish.prepMinutes);
      hashItems.push({
        dishId: dish.id,
        quantity: item.quantity,
        unitPricePaise: dish.pricePaise,
        notes: item.notes,
      });
      orderItems.push({
        dishId: dish.id,
        nameSnapshot: dish.name,
        quantity: item.quantity,
        unitPricePaise: dish.pricePaise,
        notes: item.notes,
      });
    }

    const eta = calculateEta(
      { lat: profile.lat, lng: profile.lng },
      { lat: restaurant.lat, lng: restaurant.lng },
      maxPrepMinutes,
      this.maxDeliveryRadiusKm,
    );
    if (!eta.deliverable) {
      throw new DomainError(
        "OUT_OF_DELIVERY_RADIUS",
        `${restaurant.name} is outside your delivery radius.`,
        {
          httpStatus: 400,
          hint: "Choose a restaurant within delivery range and preview again.",
        },
      );
    }

    const totals = calculateCartTotals(subtotalPaise, eta.roadDistanceKm);
    const policyResult = evaluateCart(
      toPolicyProfile(profile),
      sessionAvoid,
      policyDishes,
      toPolicyRestaurant(restaurant),
      totals.totalPaise,
      this.clock,
      this.highValueThresholdPaise,
    );

    // Check 6 (TOCTOU): re-validate open status, availability, diet, and allergens.
    if (!policyResult.ok) {
      const first = policyResult.violations[0]!;
      await this.repo.logGuardrail({
        userId,
        tool: toolName,
        rule: first.rule,
        decision: "block",
        detail: `place_order TOCTOU block: ${first.message}`,
      });
      throw new DomainError(first.code, first.message, {
        httpStatus: 400,
        hint: first.hint,
        details: { violations: policyResult.violations },
      });
    }

    // Check 4: exact cart hash equality (items, live prices, fees, profile, requiredAcks, sessionAvoid).
    const currentHash = computeCartHash({
      restaurantId: restaurant.id,
      items: hashItems,
      totals,
      profile: {
        diet: profile.diet,
        allergens: profile.allergens,
        budgetPaise: profile.budgetPaise,
        lat: profile.lat,
        lng: profile.lng,
      },
      requiredAcks: policyResult.requiredAcks,
      sessionAvoidAllergens: persistedAvoid,
    });
    if (currentHash !== preview.cartHash) {
      throw new DomainError(
        "CART_CHANGED",
        "Cart, prices, fees, address, or profile changed since preview_order was called.",
        {
          httpStatus: 400,
          hint: "Call preview_order again, show the updated preview to the user, and confirm before placing.",
        },
      );
    }

    // Check 5: all required acknowledgements present (e.g. OVER_BUDGET, HIGH_VALUE).
    const ackSet = new Set(acknowledged.map((a) => a.trim().toUpperCase()));
    const missingAcks = preview.requiredAcks.filter((req) => !ackSet.has(req));
    if (missingAcks.length > 0) {
      await this.repo.logGuardrail({
        userId,
        tool: toolName,
        rule: "acknowledgement",
        decision: "block",
        detail: `Missing required acks: ${missingAcks.join(",")}`,
      });
      throw new DomainError(
        "ACKNOWLEDGEMENT_REQUIRED",
        `Explicit user acknowledgement required for: ${missingAcks.join(", ")}.`,
        {
          httpStatus: 400,
          hint: `Ask the user to explicitly confirm ${missingAcks.join(" and ")}, then retry place_order with acknowledged=${JSON.stringify(preview.requiredAcks)}.`,
          details: { missingAcknowledgements: missingAcks },
        },
      );
    }

    // Check 7: Atomic consume + insert order + clear cart.
    const { order, idempotentReplay } = await this.repo.placeOrderAtomic({
      previewId: preview.id,
      userId,
      consumedAt: now,
      restaurantId: restaurant.id,
      restaurantNameSnapshot: restaurant.name,
      totals,
      addressSnapshot: {
        city: profile.city,
        addressLine: profile.addressLine,
        lat: profile.lat,
        lng: profile.lng,
      },
      prepMinutes: eta.prepMinutes,
      travelMinutes: eta.travelMinutes,
      etaMinutes: eta.etaMinutes,
      items: orderItems,
    });

    return {
      orderId: order.id,
      status: order.status,
      restaurantId: order.restaurantId,
      restaurantName: order.restaurantNameSnapshot,
      totals: order.totals,
      etaMinutes: order.etaMinutes,
      placedAt: order.placedAt.toISOString(),
      idempotentReplay,
    };
  }

  public async trackOrder(userId: string, orderId: string): Promise<TrackOrderResponse> {
    const order = await this.repo.getOrderByIdForUser(orderId, userId);
    if (!order) {
      throw notFoundError(`Order ${orderId}`);
    }
    const derived = deriveOrderState(
      {
        placedAt: order.placedAt,
        cancelledAt: order.cancelledAt,
        prepMinutes: order.prepMinutes,
        travelMinutes: order.travelMinutes,
        simSpeed: this.simSpeed,
      },
      this.clock.now(),
    );
    await this.repo.recordOrderEvents(order.id, derived.reachedEvents);
    return {
      orderId: order.id,
      restaurantId: order.restaurantId,
      restaurantName: order.restaurantNameSnapshot,
      status: derived.status,
      etaRemainingMinutes: derived.etaRemainingMinutes,
      timeline: derived.timeline,
      totals: order.totals,
      items: order.items,
      placedAt: order.placedAt.toISOString(),
      cancelledAt: order.cancelledAt ? order.cancelledAt.toISOString() : null,
    };
  }

  public async cancelOrder(userId: string, orderId: string): Promise<TrackOrderResponse> {
    const order = await this.repo.getOrderByIdForUser(orderId, userId);
    if (!order) {
      throw notFoundError(`Order ${orderId}`);
    }
    if (order.cancelledAt !== null) {
      return this.trackOrder(userId, orderId);
    }
    const now = this.clock.now();
    const derived = deriveOrderState(
      {
        placedAt: order.placedAt,
        cancelledAt: null,
        prepMinutes: order.prepMinutes,
        travelMinutes: order.travelMinutes,
        simSpeed: this.simSpeed,
      },
      now,
    );
    if (!CANCELLABLE_STATUSES.has(derived.status)) {
      throw new DomainError(
        "CANNOT_CANCEL",
        `Order ${orderId} cannot be cancelled in status ${derived.status}.`,
        {
          httpStatus: 400,
          hint: "Orders can only be cancelled while PLACED or ACCEPTED.",
          details: { status: derived.status },
        },
      );
    }
    const cancelled = await this.repo.markOrderCancelled(order.id, userId, now);
    if (!cancelled) {
      // Handle concurrent double-cancel idempotently instead of throwing 404.
      const raced = await this.repo.getOrderByIdForUser(order.id, userId);
      if (raced?.cancelledAt !== null && raced?.cancelledAt !== undefined) {
        return this.trackOrder(userId, orderId);
      }
      throw notFoundError(`Order ${orderId}`);
    }
    const afterState = deriveOrderState(
      {
        placedAt: cancelled.placedAt,
        cancelledAt: cancelled.cancelledAt,
        prepMinutes: cancelled.prepMinutes,
        travelMinutes: cancelled.travelMinutes,
        simSpeed: this.simSpeed,
      },
      now,
    );
    await this.repo.recordOrderEvents(cancelled.id, afterState.reachedEvents);
    return {
      orderId: cancelled.id,
      restaurantId: cancelled.restaurantId,
      restaurantName: cancelled.restaurantNameSnapshot,
      status: afterState.status,
      etaRemainingMinutes: 0,
      timeline: afterState.timeline,
      totals: cancelled.totals,
      items: cancelled.items,
      placedAt: cancelled.placedAt.toISOString(),
      cancelledAt: cancelled.cancelledAt ? cancelled.cancelledAt.toISOString() : null,
    };
  }

  public async listRawOrdersForUser(userId: string): Promise<readonly OrderRecord[]> {
    return this.repo.listOrdersForUser(userId);
  }

  public async listOrders(userId: string): Promise<readonly TrackOrderResponse[]> {
    const orders = await this.repo.listOrdersForUser(userId);
    const now = this.clock.now();
    return orders.map((order) => {
      const derived = deriveOrderState(
        {
          placedAt: order.placedAt,
          cancelledAt: order.cancelledAt,
          prepMinutes: order.prepMinutes,
          travelMinutes: order.travelMinutes,
          simSpeed: this.simSpeed,
        },
        now,
      );
      return {
        orderId: order.id,
        restaurantId: order.restaurantId,
        restaurantName: order.restaurantNameSnapshot,
        status: derived.status,
        etaRemainingMinutes: derived.etaRemainingMinutes,
        timeline: derived.timeline,
        totals: order.totals,
        items: order.items,
        placedAt: order.placedAt.toISOString(),
        cancelledAt: order.cancelledAt ? order.cancelledAt.toISOString() : null,
      };
    });
  }
}
