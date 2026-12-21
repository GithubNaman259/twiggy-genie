/**
 * @module api/domain/types
 * @requirement M1, M2, M3, M5
 * @why  Repository interface decoupling domain logic from storage so the same
 *       handlers run on Postgres (Neon/local) and in-memory tests.
 */

import type { CartTotals, Diet, DishDietClass, OrderStatus, RequiredAckCode } from "@twiggy/shared";
import type { PolicyWarning } from "@twiggy/policy";

export interface UserRecord {
  readonly id: string;
  readonly email: string;
  readonly passwordHash: string;
  readonly isEval: boolean;
  readonly createdAt: Date;
}

export interface AuthTokenRecord {
  readonly id: string;
  readonly userId: string;
  readonly tokenHash: string;
  readonly kind: "session" | "eval";
  readonly expiresAt: Date;
  readonly revokedAt: Date | null;
}

export interface ProfileRecord {
  readonly userId: string;
  readonly diet: Diet;
  readonly allergens: readonly string[];
  readonly budgetPaise: number | null;
  readonly city: string;
  readonly addressLine: string;
  readonly lat: number;
  readonly lng: number;
  readonly updatedAt: Date;
}

export interface RestaurantRecord {
  readonly id: string;
  readonly name: string;
  readonly city: string;
  readonly cuisine: string;
  readonly descriptionSafe: string;
  readonly descriptionFlagged: boolean;
  readonly lat: number;
  readonly lng: number;
  readonly rating: number;
  readonly openTime: string;
  readonly closeTime: string;
  readonly openHoursRaw: string;
  readonly isOpen: boolean;
  readonly priceBand: number;
}

export interface DishRecord {
  readonly id: string;
  readonly restaurantId: string;
  readonly name: string;
  readonly vegType: DishDietClass;
  readonly jainFriendly: boolean;
  readonly spiceLevel: number;
  readonly allergens: readonly string[];
  readonly allergensMaybe: readonly string[];
  readonly pricePaise: number;
  readonly prepMinutes: number;
  readonly rating: number;
  readonly available: boolean;
}

export interface CartItemRecord {
  readonly cartId: string;
  readonly dishId: string;
  readonly quantity: number;
  readonly unitPricePaise: number;
  readonly notes: string;
}

export interface CartRecord {
  readonly id: string;
  readonly userId: string;
  readonly restaurantId: string;
  readonly sessionAvoidAllergens: readonly string[];
  readonly updatedAt: Date;
  readonly items: readonly CartItemRecord[];
}

export interface OrderPreviewRecord {
  readonly id: string;
  readonly userId: string;
  readonly cartHash: string;
  readonly totals: CartTotals;
  readonly warnings: readonly PolicyWarning[];
  readonly requiredAcks: readonly RequiredAckCode[];
  readonly expiresAt: Date;
  readonly consumedAt: Date | null;
  readonly orderId: string | null;
  readonly createdAt: Date;
}

export interface OrderItemRecord {
  readonly orderId: string;
  readonly dishId: string;
  readonly nameSnapshot: string;
  readonly quantity: number;
  readonly unitPricePaise: number;
  readonly notes: string;
}

export interface OrderRecord {
  readonly id: string;
  readonly userId: string;
  readonly restaurantId: string;
  readonly restaurantNameSnapshot: string;
  readonly status: OrderStatus;
  readonly totals: CartTotals;
  readonly addressSnapshot: {
    readonly city: string;
    readonly addressLine: string;
    readonly lat: number;
    readonly lng: number;
  };
  readonly prepMinutes: number;
  readonly travelMinutes: number;
  readonly etaMinutes: number;
  readonly placedAt: Date;
  readonly cancelledAt: Date | null;
  readonly items: readonly OrderItemRecord[];
}

export interface AtomicPlaceOrderInput {
  readonly previewId: string;
  readonly userId: string;
  readonly consumedAt: Date;
  readonly restaurantId: string;
  readonly restaurantNameSnapshot: string;
  readonly totals: CartTotals;
  readonly addressSnapshot: OrderRecord["addressSnapshot"];
  readonly prepMinutes: number;
  readonly travelMinutes: number;
  readonly etaMinutes: number;
  readonly items: ReadonlyArray<Omit<OrderItemRecord, "orderId">>;
}

export interface GuardrailLogInput {
  readonly userId: string | null;
  readonly tool: string;
  readonly rule: string;
  readonly decision: "block" | "warn" | "sanitize";
  readonly detail: string;
}

export interface AuthenticatedContext {
  readonly userId: string;
  readonly email: string;
  readonly isEval: boolean;
  readonly tokenId: string;
  readonly tokenKind: "session" | "eval";
  readonly profile: ProfileRecord;
}

export interface ApiRepository {
  findUserByEmail(email: string): Promise<UserRecord | null>;
  createUserWithProfile(input: {
    email: string;
    passwordHash: string;
    isEval: boolean;
    profile: Omit<ProfileRecord, "userId" | "updatedAt">;
  }): Promise<{ user: UserRecord; profile: ProfileRecord }>;
  createAuthToken(input: {
    userId: string;
    tokenHash: string;
    kind: "session" | "eval";
    expiresAt: Date;
  }): Promise<AuthTokenRecord>;
  findAuthContextByTokenHash(tokenHash: string, now: Date): Promise<AuthenticatedContext | null>;
  revokeAuthToken(tokenId: string, userId: string): Promise<void>;
  getProfileByUserId(userId: string): Promise<ProfileRecord | null>;
  updateProfile(
    userId: string,
    patch: Partial<Omit<ProfileRecord, "userId" | "updatedAt">>,
  ): Promise<ProfileRecord>;
  listRestaurantsByCity(city: string): Promise<readonly RestaurantRecord[]>;
  getRestaurantById(restaurantId: string): Promise<RestaurantRecord | null>;
  listDishesByRestaurantIds(restaurantIds: readonly string[]): Promise<readonly DishRecord[]>;
  listDishesByRestaurantId(restaurantId: string): Promise<readonly DishRecord[]>;
  getDishById(dishId: string): Promise<DishRecord | null>;

  // Cart
  getCartByUserId(userId: string): Promise<CartRecord | null>;
  upsertCartItem(input: {
    userId: string;
    restaurantId: string;
    dishId: string;
    quantity: number;
    unitPricePaise: number;
    notes: string;
    mode: "add" | "set";
    replaceCart: boolean;
    sessionAvoidAllergens: readonly string[];
  }): Promise<CartRecord>;
  removeCartItem(userId: string, dishId: string): Promise<CartRecord | null>;
  updateCartAvoidAllergens(userId: string, allergens: readonly string[]): Promise<void>;
  clearCart(userId: string): Promise<void>;

  // Order previews & orders
  createOrderPreview(input: {
    userId: string;
    cartHash: string;
    totals: CartTotals;
    warnings: readonly PolicyWarning[];
    requiredAcks: readonly RequiredAckCode[];
    expiresAt: Date;
  }): Promise<OrderPreviewRecord>;
  getOrderPreviewByIdForUser(previewId: string, userId: string): Promise<OrderPreviewRecord | null>;
  placeOrderAtomic(
    input: AtomicPlaceOrderInput,
  ): Promise<{ order: OrderRecord; idempotentReplay: boolean }>;
  getOrderByIdForUser(orderId: string, userId: string): Promise<OrderRecord | null>;
  listOrdersForUser(userId: string): Promise<readonly OrderRecord[]>;
  recordOrderEvents(
    orderId: string,
    events: ReadonlyArray<{ readonly status: OrderStatus; readonly at: Date }>,
  ): Promise<void>;
  markOrderCancelled(orderId: string, userId: string, cancelledAt: Date): Promise<OrderRecord | null>;

  // Guardrail audit log
  logGuardrail(input: GuardrailLogInput): Promise<void>;
}
