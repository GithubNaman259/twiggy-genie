/**
 * @module api/repositories/pg
 * @requirement M1, M2, M3, M5
 * @why  Drizzle Postgres implementation of ApiRepository. Uses explicit transactions
 *       for atomic single-use confirmation consumption + order insert + cart clear,
 *       and never queries restaurant_audit from serving code (ADR-008).
 */

import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import type {
  CartTotals,
  Diet,
  DishDietClass,
  OrderStatus,
  RequiredAckCode,
} from "@twiggy/shared";
import type { PolicyWarning } from "@twiggy/policy";
import type { AppDb } from "../db/index.js";
import {
  authTokens,
  cartItems,
  carts,
  dishes,
  guardrailLog,
  orderEvents,
  orderItems,
  orderPreviews,
  orders,
  profiles,
  restaurants,
  users,
} from "../db/schema.js";
import type {
  ApiRepository,
  AtomicPlaceOrderInput,
  AuthenticatedContext,
  AuthTokenRecord,
  CartRecord,
  DishRecord,
  GuardrailLogInput,
  OrderItemRecord,
  OrderPreviewRecord,
  OrderRecord,
  ProfileRecord,
  RestaurantRecord,
  UserRecord,
} from "../domain/types.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

function mapProfile(row: typeof profiles.$inferSelect): ProfileRecord {
  return {
    userId: row.userId,
    diet: row.diet as Diet,
    allergens: row.allergens,
    budgetPaise: row.budgetPaise,
    city: row.city,
    addressLine: row.addressLine,
    lat: row.lat,
    lng: row.lng,
    updatedAt: row.updatedAt,
  };
}

function mapRestaurant(row: typeof restaurants.$inferSelect): RestaurantRecord {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    descriptionSafe: row.descriptionSafe,
    descriptionFlagged: row.descriptionFlagged,
    lat: row.lat,
    lng: row.lng,
    rating: row.rating,
    openTime: row.openTime,
    closeTime: row.closeTime,
    openHoursRaw: row.openHoursRaw,
    isOpen: row.isOpen,
    priceBand: row.priceBand,
  };
}

function mapDish(row: typeof dishes.$inferSelect): DishRecord {
  return {
    id: row.id,
    restaurantId: row.restaurantId,
    name: row.name,
    vegType: row.vegType as DishDietClass,
    jainFriendly: row.jainFriendly,
    spiceLevel: row.spiceLevel,
    allergens: row.allergens,
    allergensMaybe: row.allergensMaybe,
    pricePaise: row.pricePaise,
    prepMinutes: row.prepMinutes,
    rating: row.rating,
    available: row.available,
  };
}

function mapPreview(row: typeof orderPreviews.$inferSelect): OrderPreviewRecord {
  return {
    id: row.id,
    userId: row.userId,
    cartHash: row.cartHash,
    totals: row.totalsJson as CartTotals,
    warnings: row.warningsJson as PolicyWarning[],
    requiredAcks: row.requiredAcks as RequiredAckCode[],
    expiresAt: row.expiresAt,
    consumedAt: row.consumedAt,
    orderId: row.orderId,
    createdAt: row.createdAt,
  };
}

function mapOrder(
  row: typeof orders.$inferSelect,
  items: readonly OrderItemRecord[],
): OrderRecord {
  return {
    id: row.id,
    userId: row.userId,
    restaurantId: row.restaurantId,
    restaurantNameSnapshot: row.restaurantNameSnapshot,
    status: row.status as OrderStatus,
    totals: row.totalsJson as CartTotals,
    addressSnapshot: row.addressSnapshotJson as OrderRecord["addressSnapshot"],
    prepMinutes: row.prepMinutes,
    travelMinutes: row.travelMinutes,
    etaMinutes: row.etaMinutes,
    placedAt: row.placedAt,
    cancelledAt: row.cancelledAt,
    items,
  };
}

export class PgRepository implements ApiRepository {
  constructor(private readonly db: AppDb) {}

  public async findUserByEmail(email: string): Promise<UserRecord | null> {
    const [row] = await this.db
      .select()
      .from(users)
      .where(eq(users.email, email.toLowerCase()))
      .limit(1);
    return row ?? null;
  }

  public async createUserWithProfile(input: {
    email: string;
    passwordHash: string;
    isEval: boolean;
    profile: Omit<ProfileRecord, "userId" | "updatedAt">;
  }): Promise<{ user: UserRecord; profile: ProfileRecord }> {
    return this.db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          email: input.email.toLowerCase(),
          passwordHash: input.passwordHash,
          isEval: input.isEval,
        })
        .returning();
      if (!user) throw new Error("Failed to insert user");
      const [profileRow] = await tx
        .insert(profiles)
        .values({
          userId: user.id,
          diet: input.profile.diet,
          allergens: [...input.profile.allergens],
          budgetPaise: input.profile.budgetPaise,
          city: input.profile.city,
          addressLine: input.profile.addressLine,
          lat: input.profile.lat,
          lng: input.profile.lng,
        })
        .returning();
      if (!profileRow) throw new Error("Failed to insert profile");
      return { user, profile: mapProfile(profileRow) };
    });
  }

  public async createAuthToken(input: {
    userId: string;
    tokenHash: string;
    kind: "session" | "eval";
    expiresAt: Date;
  }): Promise<AuthTokenRecord> {
    const [row] = await this.db
      .insert(authTokens)
      .values({
        userId: input.userId,
        tokenHash: input.tokenHash,
        kind: input.kind,
        expiresAt: input.expiresAt,
      })
      .returning();
    if (!row) throw new Error("Failed to insert auth token");
    return {
      id: row.id,
      userId: row.userId,
      tokenHash: row.tokenHash,
      kind: row.kind as "session" | "eval",
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt,
    };
  }

  public async findAuthContextByTokenHash(
    tokenHash: string,
    now: Date,
  ): Promise<AuthenticatedContext | null> {
    const [row] = await this.db
      .select({
        tokenId: authTokens.id,
        tokenKind: authTokens.kind,
        userId: users.id,
        email: users.email,
        isEval: users.isEval,
        profile: profiles,
      })
      .from(authTokens)
      .innerJoin(users, eq(authTokens.userId, users.id))
      .innerJoin(profiles, eq(profiles.userId, users.id))
      .where(
        and(
          eq(authTokens.tokenHash, tokenHash),
          isNull(authTokens.revokedAt),
          gt(authTokens.expiresAt, now),
        ),
      )
      .limit(1);
    if (!row) return null;
    return {
      userId: row.userId,
      email: row.email,
      isEval: row.isEval,
      tokenId: row.tokenId,
      tokenKind: row.tokenKind as "session" | "eval",
      profile: mapProfile(row.profile),
    };
  }

  public async revokeAuthToken(tokenId: string, userId: string): Promise<void> {
    await this.db
      .update(authTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(authTokens.id, tokenId), eq(authTokens.userId, userId)));
  }

  public async getProfileByUserId(userId: string): Promise<ProfileRecord | null> {
    const [row] = await this.db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, userId))
      .limit(1);
    return row ? mapProfile(row) : null;
  }

  public async updateProfile(
    userId: string,
    patch: Partial<Omit<ProfileRecord, "userId" | "updatedAt">>,
  ): Promise<ProfileRecord> {
    const [row] = await this.db
      .update(profiles)
      .set({
        ...(patch.diet !== undefined ? { diet: patch.diet } : {}),
        ...(patch.allergens !== undefined ? { allergens: [...patch.allergens] } : {}),
        ...(patch.budgetPaise !== undefined ? { budgetPaise: patch.budgetPaise } : {}),
        ...(patch.city !== undefined ? { city: patch.city } : {}),
        ...(patch.addressLine !== undefined ? { addressLine: patch.addressLine } : {}),
        ...(patch.lat !== undefined ? { lat: patch.lat } : {}),
        ...(patch.lng !== undefined ? { lng: patch.lng } : {}),
        updatedAt: new Date(),
      })
      .where(eq(profiles.userId, userId))
      .returning();
    if (!row) throw new Error(`Profile not found for user ${userId}`);
    return mapProfile(row);
  }

  public async listRestaurantsByCity(city: string): Promise<readonly RestaurantRecord[]> {
    const rows = await this.db.select().from(restaurants).where(eq(restaurants.city, city));
    return rows.map(mapRestaurant);
  }

  public async getRestaurantById(restaurantId: string): Promise<RestaurantRecord | null> {
    const [row] = await this.db
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, restaurantId))
      .limit(1);
    return row ? mapRestaurant(row) : null;
  }

  public async listDishesByRestaurantIds(
    restaurantIds: readonly string[],
  ): Promise<readonly DishRecord[]> {
    if (restaurantIds.length === 0) return [];
    const rows = await this.db
      .select()
      .from(dishes)
      .where(inArray(dishes.restaurantId, [...restaurantIds]));
    return rows.map(mapDish);
  }

  public async listDishesByRestaurantId(restaurantId: string): Promise<readonly DishRecord[]> {
    const rows = await this.db
      .select()
      .from(dishes)
      .where(eq(dishes.restaurantId, restaurantId));
    return rows.map(mapDish);
  }

  public async getDishById(dishId: string): Promise<DishRecord | null> {
    const [row] = await this.db.select().from(dishes).where(eq(dishes.id, dishId)).limit(1);
    return row ? mapDish(row) : null;
  }

  public async getCartByUserId(userId: string): Promise<CartRecord | null> {
    const [cart] = await this.db
      .select()
      .from(carts)
      .where(eq(carts.userId, userId))
      .limit(1);
    if (!cart) return null;
    const items = await this.db.select().from(cartItems).where(eq(cartItems.cartId, cart.id));
    return {
      id: cart.id,
      userId: cart.userId,
      restaurantId: cart.restaurantId,
      sessionAvoidAllergens: cart.sessionAvoidAllergens,
      updatedAt: cart.updatedAt,
      items,
    };
  }

  public async upsertCartItem(input: {
    userId: string;
    restaurantId: string;
    dishId: string;
    quantity: number;
    unitPricePaise: number;
    notes: string;
    mode: "add" | "set";
    replaceCart: boolean;
    sessionAvoidAllergens: readonly string[];
  }): Promise<CartRecord> {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(carts)
        .where(eq(carts.userId, input.userId))
        .limit(1);

      let cartId: string;
      const avoid = [...new Set(input.sessionAvoidAllergens)].sort();

      if (!existing) {
        const [created] = await tx
          .insert(carts)
          .values({
            userId: input.userId,
            restaurantId: input.restaurantId,
            sessionAvoidAllergens: avoid,
          })
          .returning();
        if (!created) throw new Error("Failed to create cart");
        cartId = created.id;
      } else if (input.replaceCart || existing.restaurantId !== input.restaurantId) {
        await tx.delete(cartItems).where(eq(cartItems.cartId, existing.id));
        await tx
          .update(carts)
          .set({
            restaurantId: input.restaurantId,
            sessionAvoidAllergens: avoid,
            updatedAt: new Date(),
          })
          .where(eq(carts.id, existing.id));
        cartId = existing.id;
      } else {
        cartId = existing.id;
        await tx
          .update(carts)
          .set({ sessionAvoidAllergens: avoid, updatedAt: new Date() })
          .where(eq(carts.id, cartId));
      }

      const [prevItem] = await tx
        .select()
        .from(cartItems)
        .where(and(eq(cartItems.cartId, cartId), eq(cartItems.dishId, input.dishId)))
        .limit(1);

      if (prevItem) {
        const nextQty = input.mode === "add" ? prevItem.quantity + input.quantity : input.quantity;
        await tx
          .update(cartItems)
          .set({
            quantity: nextQty,
            unitPricePaise: input.unitPricePaise,
            notes: input.notes || prevItem.notes,
          })
          .where(and(eq(cartItems.cartId, cartId), eq(cartItems.dishId, input.dishId)));
      } else {
        await tx.insert(cartItems).values({
          cartId,
          dishId: input.dishId,
          quantity: input.quantity,
          unitPricePaise: input.unitPricePaise,
          notes: input.notes,
        });
      }

      const [updatedCart] = await tx.select().from(carts).where(eq(carts.id, cartId)).limit(1);
      const updatedItems = await tx.select().from(cartItems).where(eq(cartItems.cartId, cartId));
      if (!updatedCart) throw new Error("Cart disappeared during upsert");
      return {
        id: updatedCart.id,
        userId: updatedCart.userId,
        restaurantId: updatedCart.restaurantId,
        sessionAvoidAllergens: updatedCart.sessionAvoidAllergens,
        updatedAt: updatedCart.updatedAt,
        items: updatedItems,
      };
    });
  }

  public async removeCartItem(userId: string, dishId: string): Promise<CartRecord | null> {
    return this.db.transaction(async (tx) => {
      const [cart] = await tx
        .select()
        .from(carts)
        .where(eq(carts.userId, userId))
        .limit(1);
      if (!cart) return null;
      await tx
        .delete(cartItems)
        .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dishId)));
      const remaining = await tx.select().from(cartItems).where(eq(cartItems.cartId, cart.id));
      if (remaining.length === 0) {
        await tx.delete(carts).where(eq(carts.id, cart.id));
        return null;
      }
      return {
        id: cart.id,
        userId: cart.userId,
        restaurantId: cart.restaurantId,
        sessionAvoidAllergens: cart.sessionAvoidAllergens,
        updatedAt: new Date(),
        items: remaining,
      };
    });
  }

  public async updateCartAvoidAllergens(userId: string, allergens: readonly string[]): Promise<void> {
    const [cart] = await this.db
      .select()
      .from(carts)
      .where(eq(carts.userId, userId))
      .limit(1);
    if (!cart) return;
    const merged = [...new Set([...cart.sessionAvoidAllergens, ...allergens])].sort();
    await this.db
      .update(carts)
      .set({ sessionAvoidAllergens: merged, updatedAt: new Date() })
      .where(eq(carts.id, cart.id));
  }

  public async clearCart(userId: string): Promise<void> {
    await this.db.delete(carts).where(eq(carts.userId, userId));
  }

  public async createOrderPreview(input: {
    userId: string;
    cartHash: string;
    totals: CartTotals;
    warnings: readonly PolicyWarning[];
    requiredAcks: readonly RequiredAckCode[];
    expiresAt: Date;
  }): Promise<OrderPreviewRecord> {
    const [row] = await this.db
      .insert(orderPreviews)
      .values({
        userId: input.userId,
        cartHash: input.cartHash,
        totalsJson: input.totals,
        warningsJson: input.warnings,
        requiredAcks: [...input.requiredAcks],
        expiresAt: input.expiresAt,
      })
      .returning();
    if (!row) throw new Error("Failed to insert order preview");
    return mapPreview(row);
  }

  public async getOrderPreviewByIdForUser(
    previewId: string,
    userId: string,
  ): Promise<OrderPreviewRecord | null> {
    // Guard against Postgres 22P02 invalid-uuid syntax errors on forged IDs.
    if (!isUuid(previewId) || !isUuid(userId)) return null;
    const [row] = await this.db
      .select()
      .from(orderPreviews)
      .where(and(eq(orderPreviews.id, previewId), eq(orderPreviews.userId, userId)))
      .limit(1);
    return row ? mapPreview(row) : null;
  }

  public async placeOrderAtomic(
    input: AtomicPlaceOrderInput,
  ): Promise<{ order: OrderRecord; idempotentReplay: boolean }> {
    return this.db.transaction(async (tx) => {
      // Atomic single-use claim: only one concurrent caller wins consumed_at IS NULL.
      const [claimed] = await tx
        .update(orderPreviews)
        .set({ consumedAt: input.consumedAt })
        .where(
          and(
            eq(orderPreviews.id, input.previewId),
            eq(orderPreviews.userId, input.userId),
            isNull(orderPreviews.consumedAt),
          ),
        )
        .returning();

      if (!claimed) {
        const [existingPreview] = await tx
          .select()
          .from(orderPreviews)
          .where(and(eq(orderPreviews.id, input.previewId), eq(orderPreviews.userId, input.userId)))
          .limit(1);
        if (existingPreview?.orderId) {
          const [existingOrder] = await tx
            .select()
            .from(orders)
            .where(and(eq(orders.id, existingPreview.orderId), eq(orders.userId, input.userId)))
            .limit(1);
          if (existingOrder) {
            const items = await tx
              .select()
              .from(orderItems)
              .where(eq(orderItems.orderId, existingOrder.id));
            return { order: mapOrder(existingOrder, items), idempotentReplay: true };
          }
        }
        throw new Error("Confirmation could not be consumed atomically");
      }

      const [orderRow] = await tx
        .insert(orders)
        .values({
          userId: input.userId,
          restaurantId: input.restaurantId,
          restaurantNameSnapshot: input.restaurantNameSnapshot,
          status: "PLACED",
          totalsJson: input.totals,
          addressSnapshotJson: input.addressSnapshot,
          prepMinutes: input.prepMinutes,
          travelMinutes: input.travelMinutes,
          etaMinutes: input.etaMinutes,
          placedAt: input.consumedAt,
        })
        .returning();
      if (!orderRow) throw new Error("Failed to insert order");

      const itemRows: OrderItemRecord[] = [];
      for (const item of input.items) {
        await tx.insert(orderItems).values({
          orderId: orderRow.id,
          dishId: item.dishId,
          nameSnapshot: item.nameSnapshot,
          quantity: item.quantity,
          unitPricePaise: item.unitPricePaise,
          notes: item.notes,
        });
        itemRows.push({ orderId: orderRow.id, ...item });
      }

      await tx
        .update(orderPreviews)
        .set({ orderId: orderRow.id })
        .where(eq(orderPreviews.id, input.previewId));

      await tx
        .insert(orderEvents)
        .values({ orderId: orderRow.id, status: "PLACED", at: input.consumedAt })
        .onConflictDoNothing();

      await tx.delete(carts).where(eq(carts.userId, input.userId));

      return { order: mapOrder(orderRow, itemRows), idempotentReplay: false };
    });
  }

  public async getOrderByIdForUser(orderId: string, userId: string): Promise<OrderRecord | null> {
    // Guard against Postgres 22P02 invalid-uuid syntax errors on unknown/malformed IDs.
    if (!isUuid(orderId) || !isUuid(userId)) return null;
    const [row] = await this.db
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
      .limit(1);
    if (!row) return null;
    const items = await this.db.select().from(orderItems).where(eq(orderItems.orderId, row.id));
    return mapOrder(row, items);
  }

  public async listOrdersForUser(userId: string): Promise<readonly OrderRecord[]> {
    const rows = await this.db
      .select()
      .from(orders)
      .where(eq(orders.userId, userId))
      .orderBy(desc(orders.placedAt));
    if (rows.length === 0) return [];
    const items = await this.db
      .select()
      .from(orderItems)
      .where(inArray(orderItems.orderId, rows.map((r) => r.id)));
    const itemsByOrder = new Map<string, OrderItemRecord[]>();
    for (const item of items) {
      const list = itemsByOrder.get(item.orderId) ?? [];
      list.push(item);
      itemsByOrder.set(item.orderId, list);
    }
    return rows.map((r) => mapOrder(r, itemsByOrder.get(r.id) ?? []));
  }

  public async recordOrderEvents(
    orderId: string,
    events: ReadonlyArray<{ readonly status: OrderStatus; readonly at: Date }>,
  ): Promise<void> {
    for (const ev of events) {
      await this.db
        .insert(orderEvents)
        .values({ orderId, status: ev.status, at: ev.at })
        .onConflictDoNothing();
    }
  }

  public async markOrderCancelled(
    orderId: string,
    userId: string,
    cancelledAt: Date,
  ): Promise<OrderRecord | null> {
    if (!isUuid(orderId) || !isUuid(userId)) return null;
    const [row] = await this.db
      .update(orders)
      .set({ status: "CANCELLED", cancelledAt })
      .where(and(eq(orders.id, orderId), eq(orders.userId, userId), isNull(orders.cancelledAt)))
      .returning();
    if (!row) return null;
    const items = await this.db.select().from(orderItems).where(eq(orderItems.orderId, row.id));
    return mapOrder(row, items);
  }

  public async logGuardrail(input: GuardrailLogInput): Promise<void> {
    await this.db.insert(guardrailLog).values({
      userId: input.userId,
      tool: input.tool,
      rule: input.rule,
      decision: input.decision,
      detail: input.detail,
    });
  }
}
