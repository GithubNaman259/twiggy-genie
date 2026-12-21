/**
 * @module api/domain/types
 * @requirement M1, M2, M3, M5
 * @why  Repository interface decoupling domain logic from storage so the same
 *       handlers run on Postgres (Neon/local) and in-memory tests.
 */

import type { Diet, DishDietClass } from "@twiggy/shared";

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
}
