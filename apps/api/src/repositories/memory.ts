/**
 * @module api/repositories/memory
 * @requirement M1, M2, M3, M5
 * @why  In-memory repository implementing ApiRepository for fast, deterministic
 *       CI/unit tests against the real dataset without requiring a live Postgres server.
 */

import { randomUUID } from "node:crypto";
import type { CartTotals, OrderStatus, RequiredAckCode } from "@twiggy/shared";
import type { PolicyWarning } from "@twiggy/policy";
import type {
  ApiRepository,
  AtomicPlaceOrderInput,
  AuthenticatedContext,
  AuthTokenRecord,
  CartItemRecord,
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

export class InMemoryRepository implements ApiRepository {
  private readonly users = new Map<string, UserRecord>();
  private readonly usersByEmail = new Map<string, string>();
  private readonly profiles = new Map<string, ProfileRecord>();
  private readonly tokens = new Map<string, AuthTokenRecord>();
  private readonly tokenIdByHash = new Map<string, string>();
  private readonly restaurants = new Map<string, RestaurantRecord>();
  private readonly dishesById = new Map<string, DishRecord>();
  private readonly dishesByRestaurant = new Map<string, DishRecord[]>();
  private readonly cartsByUser = new Map<string, CartRecord>();
  private readonly previews = new Map<string, OrderPreviewRecord>();
  private readonly orders = new Map<string, OrderRecord>();
  private readonly orderEvents = new Map<string, Map<OrderStatus, Date>>();
  public readonly guardrailLogs: GuardrailLogInput[] = [];

  public seedCatalog(
    restaurants: readonly RestaurantRecord[],
    dishes: readonly DishRecord[],
  ): void {
    this.restaurants.clear();
    this.dishesById.clear();
    this.dishesByRestaurant.clear();
    for (const r of restaurants) {
      this.restaurants.set(r.id, r);
    }
    for (const d of dishes) {
      this.dishesById.set(d.id, d);
      const list = this.dishesByRestaurant.get(d.restaurantId) ?? [];
      list.push(d);
      this.dishesByRestaurant.set(d.restaurantId, list);
    }
  }

  /** Helper for TOCTOU tests: mutate a restaurant's open flag dynamically. */
  public setRestaurantOpen(restaurantId: string, isOpen: boolean): void {
    const r = this.restaurants.get(restaurantId);
    if (r) this.restaurants.set(restaurantId, { ...r, isOpen });
  }

  /** Helper for TOCTOU tests: mutate a dish price or availability dynamically. */
  public updateDish(dishId: string, patch: Partial<Pick<DishRecord, "pricePaise" | "available">>): void {
    const d = this.dishesById.get(dishId);
    if (!d) return;
    const updated = { ...d, ...patch };
    this.dishesById.set(dishId, updated);
    const list = this.dishesByRestaurant.get(d.restaurantId);
    if (list) {
      const idx = list.findIndex((item) => item.id === dishId);
      if (idx >= 0) list[idx] = updated;
    }
  }

  public async findUserByEmail(email: string): Promise<UserRecord | null> {
    const id = this.usersByEmail.get(email.toLowerCase());
    return id ? (this.users.get(id) ?? null) : null;
  }

  public async createUserWithProfile(input: {
    email: string;
    passwordHash: string;
    isEval: boolean;
    profile: Omit<ProfileRecord, "userId" | "updatedAt">;
  }): Promise<{ user: UserRecord; profile: ProfileRecord }> {
    const userId = randomUUID();
    const now = new Date();
    const user: UserRecord = {
      id: userId,
      email: input.email.toLowerCase(),
      passwordHash: input.passwordHash,
      isEval: input.isEval,
      createdAt: now,
    };
    const profile: ProfileRecord = {
      userId,
      ...input.profile,
      updatedAt: now,
    };
    this.users.set(userId, user);
    this.usersByEmail.set(user.email, userId);
    this.profiles.set(userId, profile);
    return { user, profile };
  }

  public async createAuthToken(input: {
    userId: string;
    tokenHash: string;
    kind: "session" | "eval";
    expiresAt: Date;
  }): Promise<AuthTokenRecord> {
    const record: AuthTokenRecord = {
      id: randomUUID(),
      userId: input.userId,
      tokenHash: input.tokenHash,
      kind: input.kind,
      expiresAt: input.expiresAt,
      revokedAt: null,
    };
    this.tokens.set(record.id, record);
    this.tokenIdByHash.set(record.tokenHash, record.id);
    return record;
  }

  public async findAuthContextByTokenHash(
    tokenHash: string,
    now: Date,
  ): Promise<AuthenticatedContext | null> {
    const tokenId = this.tokenIdByHash.get(tokenHash);
    if (!tokenId) return null;
    const token = this.tokens.get(tokenId);
    if (!token || token.revokedAt !== null || token.expiresAt.getTime() <= now.getTime()) {
      return null;
    }
    const user = this.users.get(token.userId);
    const profile = this.profiles.get(token.userId);
    if (!user || !profile) return null;
    return {
      userId: user.id,
      email: user.email,
      isEval: user.isEval,
      tokenId: token.id,
      tokenKind: token.kind,
      profile,
    };
  }

  public async revokeAuthToken(tokenId: string, userId: string): Promise<void> {
    const token = this.tokens.get(tokenId);
    if (!token || token.userId !== userId) return;
    this.tokens.set(tokenId, { ...token, revokedAt: new Date() });
  }

  public async getProfileByUserId(userId: string): Promise<ProfileRecord | null> {
    return this.profiles.get(userId) ?? null;
  }

  public async updateProfile(
    userId: string,
    patch: Partial<Omit<ProfileRecord, "userId" | "updatedAt">>,
  ): Promise<ProfileRecord> {
    const current = this.profiles.get(userId);
    if (!current) throw new Error(`Profile not found for user ${userId}`);
    const updated: ProfileRecord = { ...current, ...patch, updatedAt: new Date() };
    this.profiles.set(userId, updated);
    return updated;
  }

  public async listRestaurantsByCity(city: string): Promise<readonly RestaurantRecord[]> {
    return [...this.restaurants.values()].filter(
      (r) => r.city.toLowerCase() === city.toLowerCase(),
    );
  }

  public async getRestaurantById(restaurantId: string): Promise<RestaurantRecord | null> {
    return this.restaurants.get(restaurantId) ?? null;
  }

  public async listDishesByRestaurantIds(
    restaurantIds: readonly string[],
  ): Promise<readonly DishRecord[]> {
    const out: DishRecord[] = [];
    for (const id of restaurantIds) {
      const list = this.dishesByRestaurant.get(id);
      if (list) out.push(...list);
    }
    return out;
  }

  public async listDishesByRestaurantId(restaurantId: string): Promise<readonly DishRecord[]> {
    return this.dishesByRestaurant.get(restaurantId) ?? [];
  }

  public async getDishById(dishId: string): Promise<DishRecord | null> {
    return this.dishesById.get(dishId) ?? null;
  }

  public async getCartByUserId(userId: string): Promise<CartRecord | null> {
    return this.cartsByUser.get(userId) ?? null;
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
    const current = this.cartsByUser.get(input.userId);
    const shouldReset =
      !current || input.replaceCart || current.restaurantId !== input.restaurantId;
    const cartId = shouldReset ? randomUUID() : current.id;
    const items: CartItemRecord[] = shouldReset ? [] : [...current.items];
    const existingIdx = items.findIndex((i) => i.dishId === input.dishId);

    if (existingIdx >= 0) {
      const prev = items[existingIdx]!;
      const nextQty = input.mode === "add" ? prev.quantity + input.quantity : input.quantity;
      items[existingIdx] = {
        ...prev,
        quantity: nextQty,
        unitPricePaise: input.unitPricePaise,
        notes: input.notes || prev.notes,
      };
    } else {
      items.push({
        cartId,
        dishId: input.dishId,
        quantity: input.quantity,
        unitPricePaise: input.unitPricePaise,
        notes: input.notes,
      });
    }

    const updated: CartRecord = {
      id: cartId,
      userId: input.userId,
      restaurantId: input.restaurantId,
      sessionAvoidAllergens: [...new Set(input.sessionAvoidAllergens)].sort(),
      updatedAt: new Date(),
      items,
    };
    this.cartsByUser.set(input.userId, updated);
    return updated;
  }

  public async removeCartItem(userId: string, dishId: string): Promise<CartRecord | null> {
    const current = this.cartsByUser.get(userId);
    if (!current) return null;
    const nextItems = current.items.filter((i) => i.dishId !== dishId);
    if (nextItems.length === 0) {
      this.cartsByUser.delete(userId);
      return null;
    }
    const updated: CartRecord = { ...current, items: nextItems, updatedAt: new Date() };
    this.cartsByUser.set(userId, updated);
    return updated;
  }

  public async updateCartAvoidAllergens(userId: string, allergens: readonly string[]): Promise<void> {
    const current = this.cartsByUser.get(userId);
    if (!current) return;
    this.cartsByUser.set(userId, {
      ...current,
      sessionAvoidAllergens: [...new Set([...current.sessionAvoidAllergens, ...allergens])].sort(),
      updatedAt: new Date(),
    });
  }

  public async clearCart(userId: string): Promise<void> {
    this.cartsByUser.delete(userId);
  }

  public async createOrderPreview(input: {
    userId: string;
    cartHash: string;
    totals: CartTotals;
    warnings: readonly PolicyWarning[];
    requiredAcks: readonly RequiredAckCode[];
    expiresAt: Date;
  }): Promise<OrderPreviewRecord> {
    const record: OrderPreviewRecord = {
      id: randomUUID(),
      userId: input.userId,
      cartHash: input.cartHash,
      totals: input.totals,
      warnings: [...input.warnings],
      requiredAcks: [...input.requiredAcks],
      expiresAt: input.expiresAt,
      consumedAt: null,
      orderId: null,
      createdAt: new Date(),
    };
    this.previews.set(record.id, record);
    return record;
  }

  public async getOrderPreviewByIdForUser(
    previewId: string,
    userId: string,
  ): Promise<OrderPreviewRecord | null> {
    const p = this.previews.get(previewId);
    if (!p || p.userId !== userId) return null;
    return p;
  }

  public async placeOrderAtomic(
    input: AtomicPlaceOrderInput,
  ): Promise<{ order: OrderRecord; idempotentReplay: boolean }> {
    const preview = this.previews.get(input.previewId);
    if (!preview || preview.userId !== input.userId) {
      throw new Error("Preview not found for user");
    }
    if (preview.consumedAt !== null && preview.orderId !== null) {
      const existing = this.orders.get(preview.orderId);
      if (existing) {
        return { order: existing, idempotentReplay: true };
      }
    }
    const orderId = randomUUID();
    const orderItems: OrderItemRecord[] = input.items.map((item) => ({
      orderId,
      ...item,
    }));
    const order: OrderRecord = {
      id: orderId,
      userId: input.userId,
      restaurantId: input.restaurantId,
      restaurantNameSnapshot: input.restaurantNameSnapshot,
      status: "PLACED",
      totals: input.totals,
      addressSnapshot: input.addressSnapshot,
      prepMinutes: input.prepMinutes,
      travelMinutes: input.travelMinutes,
      etaMinutes: input.etaMinutes,
      placedAt: input.consumedAt,
      cancelledAt: null,
      items: orderItems,
    };
    this.orders.set(orderId, order);
    this.previews.set(preview.id, {
      ...preview,
      consumedAt: input.consumedAt,
      orderId,
    });
    this.cartsByUser.delete(input.userId);
    await this.recordOrderEvents(orderId, [{ status: "PLACED", at: input.consumedAt }]);
    return { order, idempotentReplay: false };
  }

  public async getOrderByIdForUser(orderId: string, userId: string): Promise<OrderRecord | null> {
    const o = this.orders.get(orderId);
    if (!o || o.userId !== userId) return null;
    return o;
  }

  public async listOrdersForUser(userId: string): Promise<readonly OrderRecord[]> {
    return [...this.orders.values()]
      .filter((o) => o.userId === userId)
      .sort((a, b) => b.placedAt.getTime() - a.placedAt.getTime());
  }

  public async recordOrderEvents(
    orderId: string,
    events: ReadonlyArray<{ readonly status: OrderStatus; readonly at: Date }>,
  ): Promise<void> {
    const map = this.orderEvents.get(orderId) ?? new Map<OrderStatus, Date>();
    for (const ev of events) {
      if (!map.has(ev.status)) map.set(ev.status, ev.at);
    }
    this.orderEvents.set(orderId, map);
  }

  public async markOrderCancelled(
    orderId: string,
    userId: string,
    cancelledAt: Date,
  ): Promise<OrderRecord | null> {
    const o = this.orders.get(orderId);
    if (!o || o.userId !== userId) return null;
    const updated: OrderRecord = { ...o, status: "CANCELLED", cancelledAt };
    this.orders.set(orderId, updated);
    return updated;
  }

  public async logGuardrail(input: GuardrailLogInput): Promise<void> {
    this.guardrailLogs.push(input);
  }
}
