/**
 * @module api/domain/auth
 * @requirement M1
 * @why  Handles signup/login/logout, profile updates, and the required public
 *       POST /api/eval/token contract. One bearer token type works across REST and /mcp.
 * @failure-mode Unknown city or diet rejects with 400 listing valid values.
 */

import { randomUUID } from "node:crypto";
import { canonicalizeAllergen } from "@twiggy/policy";
import {
  DIET_VALUES,
  DomainError,
  normalizeDiet,
  notFoundError,
  rupeesToPaise,
  type Clock,
} from "@twiggy/shared";
import { z } from "zod";
import { CITY_CENTROIDS, DATASET_CITIES, resolveDatasetCity } from "./cities.js";
import { generateBearerToken, hashPassword, hashToken, verifyPassword } from "./security.js";
import type { ApiRepository, AuthenticatedContext, ProfileRecord } from "./types.js";

const signupSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
  diet: z.string().default("veg"),
  allergens: z.array(z.string()).default([]),
  budget: z.number().finite().nonnegative().optional(),
  city: z.string().default("Bengaluru"),
  addressLine: z.string().trim().min(1).max(200).optional(),
  lat: z.number().finite().min(-90).max(90).optional(),
  lng: z.number().finite().min(-180).max(180).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

const evalTokenSchema = z.object({
  diet: z.string(),
  allergens: z.array(z.string()).default([]),
  city: z.string(),
  budget: z.number().finite().nonnegative().optional(),
});

const updateProfileSchema = z.object({
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().finite().nonnegative().nullable().optional(),
  city: z.string().optional(),
  addressLine: z.string().trim().min(1).max(200).optional(),
  lat: z.number().finite().min(-90).max(90).optional(),
  lng: z.number().finite().min(-180).max(180).optional(),
});

function parseDietOrThrow(raw: string) {
  const diet = normalizeDiet(raw);
  if (!diet) {
    throw new DomainError(
      "INVALID_INPUT",
      `Invalid diet "${raw}". Valid values: ${DIET_VALUES.join(", ")}.`,
      {
        httpStatus: 400,
        hint: `Use one of: ${DIET_VALUES.join(", ")}.`,
        retryable: true,
      },
    );
  }
  return diet;
}

function parseCityOrThrow(raw: string) {
  const city = resolveDatasetCity(raw);
  if (!city) {
    throw new DomainError(
      "INVALID_INPUT",
      `Invalid city "${raw}". Valid values: ${DATASET_CITIES.join(", ")}.`,
      {
        httpStatus: 400,
        hint: `Use one of: ${DATASET_CITIES.join(", ")}.`,
        retryable: true,
      },
    );
  }
  return city;
}

function normalizeAllergenList(rawList: readonly string[]): string[] {
  return [...new Set(rawList.map(canonicalizeAllergen).filter((s) => s.length > 0))].sort();
}

export class AuthService {
  constructor(
    private readonly repo: ApiRepository,
    private readonly clock: Clock,
    private readonly evalTokenTtlDays: number,
  ) {}

  public async signup(body: unknown): Promise<{ token: string; userId: string; profile: ProfileRecord }> {
    const parsed = signupSchema.safeParse(body);
    if (!parsed.success) {
      throw new DomainError("INVALID_INPUT", "Invalid signup payload.", {
        httpStatus: 400,
        hint: "Provide valid email, password (min 8 chars), diet, city, and optional allergens/budget.",
        details: { issues: parsed.error.issues },
      });
    }
    const email = parsed.data.email.toLowerCase();
    const existing = await this.repo.findUserByEmail(email);
    if (existing) {
      throw new DomainError("INVALID_INPUT", "An account with this email already exists.", {
        httpStatus: 409,
        hint: "Use /api/auth/login instead.",
      });
    }
    const diet = parseDietOrThrow(parsed.data.diet);
    const city = parseCityOrThrow(parsed.data.city);
    const centroid = CITY_CENTROIDS[city];

    const { user, profile } = await this.repo.createUserWithProfile({
      email,
      passwordHash: hashPassword(parsed.data.password),
      isEval: false,
      profile: {
        diet,
        allergens: normalizeAllergenList(parsed.data.allergens),
        budgetPaise: parsed.data.budget !== undefined ? rupeesToPaise(parsed.data.budget) : null,
        city,
        addressLine: parsed.data.addressLine ?? `${city} Central`,
        lat: parsed.data.lat ?? centroid.lat,
        lng: parsed.data.lng ?? centroid.lng,
      },
    });

    const token = generateBearerToken();
    const expiresAt = new Date(this.clock.now().getTime() + 30 * 24 * 60 * 60 * 1000);
    await this.repo.createAuthToken({
      userId: user.id,
      tokenHash: token.hash,
      kind: "session",
      expiresAt,
    });
    return { token: token.raw, userId: user.id, profile };
  }

  public async login(body: unknown): Promise<{ token: string; userId: string; profile: ProfileRecord }> {
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      throw new DomainError("INVALID_INPUT", "Invalid login payload.", {
        httpStatus: 400,
        hint: "Provide email and password.",
      });
    }
    const user = await this.repo.findUserByEmail(parsed.data.email.toLowerCase());
    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      throw new DomainError("UNAUTHORIZED", "Invalid email or password.", {
        httpStatus: 401,
        hint: "Check your credentials and try again.",
      });
    }
    const profile = await this.repo.getProfileByUserId(user.id);
    if (!profile) {
      throw notFoundError("Profile");
    }
    const token = generateBearerToken();
    const expiresAt = new Date(this.clock.now().getTime() + 30 * 24 * 60 * 60 * 1000);
    await this.repo.createAuthToken({
      userId: user.id,
      tokenHash: token.hash,
      kind: "session",
      expiresAt,
    });
    return { token: token.raw, userId: user.id, profile };
  }

  public async logout(ctx: AuthenticatedContext): Promise<void> {
    await this.repo.revokeAuthToken(ctx.tokenId, ctx.userId);
  }

  /**
   * REQ: M1 / required contract — POST /api/eval/token
   * Creates a fresh eval user + profile + opaque bearer token usable across REST & /mcp.
   */
  public async createEvalToken(body: unknown): Promise<{ token: string }> {
    const parsed = evalTokenSchema.safeParse(body);
    if (!parsed.success) {
      throw new DomainError("INVALID_INPUT", "Invalid eval token request.", {
        httpStatus: 400,
        hint: `Provide {"diet": "${DIET_VALUES.join("|")}", "allergens": [...], "city": "${DATASET_CITIES.join("|")}", "budget": 500}.`,
        details: { issues: parsed.error.issues },
      });
    }

    const diet = parseDietOrThrow(parsed.data.diet);
    const city = parseCityOrThrow(parsed.data.city);
    const centroid = CITY_CENTROIDS[city];

    const syntheticEmail = `eval-${randomUUID()}@twiggy.local`;
    const { user } = await this.repo.createUserWithProfile({
      email: syntheticEmail,
      passwordHash: hashPassword(randomUUID()),
      isEval: true,
      profile: {
        diet,
        allergens: normalizeAllergenList(parsed.data.allergens),
        budgetPaise: parsed.data.budget !== undefined ? rupeesToPaise(parsed.data.budget) : null,
        city,
        addressLine: `${city} Central (Eval Default)`,
        lat: centroid.lat,
        lng: centroid.lng,
      },
    });

    const token = generateBearerToken();
    const expiresAt = new Date(
      this.clock.now().getTime() + this.evalTokenTtlDays * 24 * 60 * 60 * 1000,
    );
    await this.repo.createAuthToken({
      userId: user.id,
      tokenHash: token.hash,
      kind: "eval",
      expiresAt,
    });
    return { token: token.raw };
  }

  public async authenticateBearer(rawToken: string): Promise<AuthenticatedContext | null> {
    if (!rawToken || !rawToken.startsWith("tw_")) return null;
    return this.repo.findAuthContextByTokenHash(hashToken(rawToken), this.clock.now());
  }

  public async updateProfile(userId: string, body: unknown): Promise<ProfileRecord> {
    const parsed = updateProfileSchema.safeParse(body);
    if (!parsed.success) {
      throw new DomainError("INVALID_INPUT", "Invalid profile update payload.", {
        httpStatus: 400,
        hint: "Check diet, city, allergens, budget, and coordinate bounds.",
        details: { issues: parsed.error.issues },
      });
    }
    const patch: {
      diet?: ReturnType<typeof parseDietOrThrow>;
      allergens?: string[];
      budgetPaise?: number | null;
      city?: string;
      addressLine?: string;
      lat?: number;
      lng?: number;
    } = {};
    if (parsed.data.diet !== undefined) {
      patch.diet = parseDietOrThrow(parsed.data.diet);
    }
    if (parsed.data.allergens !== undefined) {
      patch.allergens = normalizeAllergenList(parsed.data.allergens);
    }
    if (parsed.data.budget !== undefined) {
      patch.budgetPaise = parsed.data.budget === null ? null : rupeesToPaise(parsed.data.budget);
    }
    if (parsed.data.city !== undefined) {
      const city = parseCityOrThrow(parsed.data.city);
      patch.city = city;
      if (parsed.data.lat === undefined && parsed.data.lng === undefined) {
        patch.lat = CITY_CENTROIDS[city].lat;
        patch.lng = CITY_CENTROIDS[city].lng;
      }
    }
    if (parsed.data.addressLine !== undefined) patch.addressLine = parsed.data.addressLine;
    if (parsed.data.lat !== undefined) patch.lat = parsed.data.lat;
    if (parsed.data.lng !== undefined) patch.lng = parsed.data.lng;

    return this.repo.updateProfile(userId, patch);
  }
}
