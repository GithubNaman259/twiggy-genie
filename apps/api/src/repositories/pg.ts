/**
 * @module api/repositories/pg
 * @requirement M1, M2, M5
 * @why  Drizzle Postgres implementation of ApiRepository. Uses explicit column
 *       projections and never touches restaurant_audit from serving code (ADR-008).
 */

import { and, eq, gt, inArray, isNull } from "drizzle-orm";
import type { Diet, DishDietClass } from "@twiggy/shared";
import type { AppDb } from "../db/index.js";
import { authTokens, dishes, profiles, restaurants, users } from "../db/schema.js";
import type {
  ApiRepository,
  AuthenticatedContext,
  AuthTokenRecord,
  DishRecord,
  ProfileRecord,
  RestaurantRecord,
  UserRecord,
} from "../domain/types.js";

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
}
