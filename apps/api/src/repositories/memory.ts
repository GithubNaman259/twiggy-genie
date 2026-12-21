/**
 * @module api/repositories/memory
 * @requirement M1, M2, M5
 * @why  In-memory repository implementing ApiRepository for fast, deterministic
 *       CI/unit tests against the real dataset without requiring a live Postgres server.
 */

import { randomUUID } from "node:crypto";
import type {
  ApiRepository,
  AuthenticatedContext,
  AuthTokenRecord,
  DishRecord,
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
  private readonly dishesByRestaurant = new Map<string, DishRecord[]>();

  public seedCatalog(
    restaurants: readonly RestaurantRecord[],
    dishes: readonly DishRecord[],
  ): void {
    this.restaurants.clear();
    this.dishesByRestaurant.clear();
    for (const r of restaurants) {
      this.restaurants.set(r.id, r);
    }
    for (const d of dishes) {
      const list = this.dishesByRestaurant.get(d.restaurantId) ?? [];
      list.push(d);
      this.dishesByRestaurant.set(d.restaurantId, list);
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
    if (!current) {
      throw new Error(`Profile not found for user ${userId}`);
    }
    const updated: ProfileRecord = {
      ...current,
      ...patch,
      updatedAt: new Date(),
    };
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
}
