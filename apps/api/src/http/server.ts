/**
 * @module api/http/server
 * @requirement M1, M2, M3, Eng
 * @why  Express app factory mounting health, auth, required POST /api/eval/token,
 *       profile, and catalog search/menu endpoints. Conditional Origin check
 *       allows non-browser clients (curl, Cursor, hidden-test agents) while
 *       restricting browser CORS origins.
 */

import cors from "cors";
import express, { type Express, type NextFunction, type Response } from "express";
import { DomainError } from "@twiggy/shared";
import type { AppConfig } from "../config.js";
import type { AuthService } from "../domain/auth.js";
import type { CatalogService } from "../domain/catalog.js";
import {
  createAuthMiddleware,
  createRateLimiter,
  errorHandler,
  requestIdMiddleware,
  type AuthedRequest,
} from "./middleware.js";

export interface AppDeps {
  readonly config: AppConfig;
  readonly authService: AuthService;
  readonly catalogService: CatalogService;
}

function parseOptionalNumber(raw: unknown): number | undefined {
  if (typeof raw !== "string" || raw.trim() === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function parseOptionalBool(raw: unknown): boolean | undefined {
  if (raw === "true" || raw === "1") return true;
  if (raw === "false" || raw === "0") return false;
  return undefined;
}

function parseAllergensQuery(raw: unknown): string[] {
  if (typeof raw !== "string" || raw.trim() === "") return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function asyncHandler(
  fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    void fn(req, res, next).catch(next);
  };
}

export function createApp(deps: AppDeps): Express {
  const { config, authService, catalogService } = deps;
  const app = express();

  app.set("trust proxy", config.trustProxy);
  app.use(requestIdMiddleware);

  // SECURITY: Validate Origin only when present so non-browser clients (curl, MCP agents) work seamlessly.
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (config.allowedOrigins.includes(origin) || config.nodeEnv !== "production") {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      exposedHeaders: ["x-request-id"],
    }),
  );

  app.use(express.json({ limit: "256kb" }));

  const requireAuth = createAuthMiddleware(authService);
  const evalLimiter = createRateLimiter(config.evalTokenRateLimitPerMin, "eval-token");
  const apiLimiter = createRateLimiter(config.apiRateLimitPerMin, "api");

  app.get("/healthz", (_req, res) => {
    res.json({ ok: true, service: "twiggy-api", ts: new Date().toISOString() });
  });

  // Public required contract: POST /api/eval/token
  app.post(
    "/api/eval/token",
    evalLimiter,
    asyncHandler(async (req, res) => {
      const result = await authService.createEvalToken(req.body);
      res.status(200).json(result);
    }),
  );

  // Auth routes
  app.post(
    "/api/auth/signup",
    apiLimiter,
    asyncHandler(async (req, res) => {
      const result = await authService.signup(req.body);
      res.status(201).json(result);
    }),
  );

  app.post(
    "/api/auth/login",
    apiLimiter,
    asyncHandler(async (req, res) => {
      const result = await authService.login(req.body);
      res.status(200).json(result);
    }),
  );

  app.post(
    "/api/auth/logout",
    requireAuth,
    asyncHandler(async (req, res) => {
      await authService.logout(req.auth!);
      res.status(200).json({ ok: true });
    }),
  );

  // Profile routes (strictly scoped to authenticated user)
  app.get("/api/profile", requireAuth, (req: AuthedRequest, res) => {
    const auth = req.auth!;
    res.json({
      userId: auth.userId,
      email: auth.email,
      isEval: auth.isEval,
      profile: auth.profile,
    });
  });

  app.put(
    "/api/profile",
    requireAuth,
    asyncHandler(async (req, res) => {
      const profile = await authService.updateProfile(req.auth!.userId, req.body);
      res.json({ profile });
    }),
  );

  // Catalog routes (implicit diet + allergen enforcement from profile)
  app.get(
    "/api/restaurants",
    apiLimiter,
    requireAuth,
    asyncHandler(async (req, res) => {
      const result = await catalogService.searchRestaurants(req.auth!.profile, {
        query: typeof req.query["query"] === "string" ? req.query["query"] : undefined,
        cuisine: typeof req.query["cuisine"] === "string" ? req.query["cuisine"] : undefined,
        vegOnly: parseOptionalBool(req.query["veg_only"]),
        maxPriceRupees: parseOptionalNumber(req.query["max_price"]),
        minRating: parseOptionalNumber(req.query["min_rating"]),
        maxEtaMinutes: parseOptionalNumber(req.query["max_eta_minutes"]),
        spiceMin: parseOptionalNumber(req.query["spice_min"]),
        spiceMax: parseOptionalNumber(req.query["spice_max"]),
        openNow: parseOptionalBool(req.query["open_now"]),
        avoidAllergens: parseAllergensQuery(req.query["avoid_allergens"]),
        limit: parseOptionalNumber(req.query["limit"]),
        cursor: typeof req.query["cursor"] === "string" ? req.query["cursor"] : undefined,
      });
      res.json(result);
    }),
  );

  app.get(
    "/api/restaurants/:id/menu",
    apiLimiter,
    requireAuth,
    asyncHandler(async (req, res) => {
      const rawId = req.params["id"];
      const restaurantId = typeof rawId === "string" ? rawId : rawId?.[0];
      if (!restaurantId) {
        throw new DomainError("INVALID_INPUT", "Restaurant id is required.", {
          httpStatus: 400,
          hint: "Pass a restaurant id such as R001.",
        });
      }
      const result = await catalogService.getMenu(req.auth!.profile, restaurantId, {
        vegOnly: parseOptionalBool(req.query["veg_only"]),
        maxPriceRupees: parseOptionalNumber(req.query["max_price"]),
        spiceMax: parseOptionalNumber(req.query["spice_max"]),
        avoidAllergens: parseAllergensQuery(req.query["avoid_allergens"]),
        hideUnsafe: parseOptionalBool(req.query["hide_unsafe"]),
      });
      res.json(result);
    }),
  );

  app.use((_req, res) => {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "Route not found.",
        hint: "Check the endpoint path and HTTP method.",
        retryable: false,
      },
    });
  });

  app.use(errorHandler);
  return app;
}
