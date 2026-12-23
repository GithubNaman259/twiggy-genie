/**
 * @module api/http/server
 * @requirement M1, M2, M3, G3, Eng
 * @why  Express app factory mounting health, auth, required POST /api/eval/token,
 *       profile, catalog search/menu, cart, orders, and SSE order tracking.
 */

import cors from "cors";
import express, { type Express, type NextFunction, type Response } from "express";
import { DomainError } from "@twiggy/shared";
import type { AppConfig } from "../config.js";
import type { AuthService } from "../domain/auth.js";
import type { CartService } from "../domain/cart.js";
import type { CatalogService } from "../domain/catalog.js";
import type { OrderService } from "../domain/orders.js";
import { computeUserPreferences } from "../domain/preferences.js";
import { createMcpPostHandler, mcpMethodNotAllowedHandler } from "../mcp/httpHandler.js";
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
  readonly cartService: CartService;
  readonly orderService: OrderService;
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

function extractParam(raw: string | string[] | undefined): string | undefined {
  return typeof raw === "string" ? raw : raw?.[0];
}

function asyncHandler(
  fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    void fn(req, res, next).catch(next);
  };
}

export function createApp(deps: AppDeps): Express {
  const { config, authService, catalogService, cartService, orderService } = deps;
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
      exposedHeaders: ["x-request-id", "mcp-session-id"],
    }),
  );

  app.use(express.json({ limit: "256kb" }));

  const requireAuth = createAuthMiddleware(authService);
  const evalLimiter = createRateLimiter(config.evalTokenRateLimitPerMin, "eval-token");
  const apiLimiter = createRateLimiter(config.apiRateLimitPerMin, "api");

  app.get("/healthz", (_req, res) => {
    res.json({ ok: true, service: "twiggy-api", ts: new Date().toISOString() });
  });

  // Remote stateless Streamable HTTP MCP endpoint (M3) — shared bearer auth middleware
  const mcpPost = createMcpPostHandler({ catalogService, cartService, orderService });
  app.post("/mcp", apiLimiter, requireAuth, asyncHandler(mcpPost));
  app.get("/mcp", requireAuth, mcpMethodNotAllowedHandler);
  app.delete("/mcp", requireAuth, mcpMethodNotAllowedHandler);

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

  // Profile routes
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

  // Catalog routes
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
      const restaurantId = extractParam(req.params["id"]);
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

  // Cart routes
  app.get(
    "/api/cart",
    apiLimiter,
    requireAuth,
    asyncHandler(async (req, res) => {
      const view = await cartService.viewCart(req.auth!.userId, req.auth!.profile);
      res.json(view);
    }),
  );

  app.post(
    "/api/cart/items",
    apiLimiter,
    requireAuth,
    asyncHandler(async (req, res) => {
      const view = await cartService.modifyCart(req.auth!.userId, req.auth!.profile, req.body, "rest_cart");
      res.json(view);
    }),
  );

  app.delete(
    "/api/cart",
    apiLimiter,
    requireAuth,
    asyncHandler(async (req, res) => {
      await cartService.clearCart(req.auth!.userId);
      res.json({ ok: true });
    }),
  );

  // Order routes
  app.post(
    "/api/orders/preview",
    apiLimiter,
    requireAuth,
    asyncHandler(async (req, res) => {
      const preview = await orderService.previewOrder(
        req.auth!.userId,
        req.auth!.profile,
        req.body,
        "rest_preview_order",
      );
      res.json(preview);
    }),
  );

  app.post(
    "/api/orders",
    apiLimiter,
    requireAuth,
    asyncHandler(async (req, res) => {
      const order = await orderService.placeOrder(
        req.auth!.userId,
        req.auth!.profile,
        req.body,
        "rest_place_order",
      );
      res.status(order.idempotentReplay ? 200 : 201).json(order);
    }),
  );

  app.get(
    "/api/orders",
    apiLimiter,
    requireAuth,
    asyncHandler(async (req, res) => {
      const orders = await orderService.listOrders(req.auth!.userId);
      res.json({ orders });
    }),
  );

  // G2: Preference memory ("your usual?") — strictly user-scoped suggestions, never auto-orders.
  app.get(
    "/api/preferences",
    apiLimiter,
    requireAuth,
    asyncHandler(async (req, res) => {
      const orders = await orderService.listRawOrdersForUser(req.auth!.userId);
      res.json(computeUserPreferences(orders));
    }),
  );

  app.get(
    "/api/orders/:id",
    apiLimiter,
    requireAuth,
    asyncHandler(async (req, res) => {
      const orderId = extractParam(req.params["id"]);
      if (!orderId) {
        throw new DomainError("INVALID_INPUT", "Order id is required.", {
          httpStatus: 400,
          hint: "Pass a valid order id.",
        });
      }
      const order = await orderService.trackOrder(req.auth!.userId, orderId);
      res.json(order);
    }),
  );

  app.post(
    "/api/orders/:id/cancel",
    apiLimiter,
    requireAuth,
    asyncHandler(async (req, res) => {
      const orderId = extractParam(req.params["id"]);
      if (!orderId) {
        throw new DomainError("INVALID_INPUT", "Order id is required.", {
          httpStatus: 400,
          hint: "Pass a valid order id.",
        });
      }
      const order = await orderService.cancelOrder(req.auth!.userId, orderId);
      res.json(order);
    }),
  );

  // G3: Live order tracking SSE stream driven by the timestamp simulator
  app.get(
    "/api/orders/:id/stream",
    requireAuth,
    asyncHandler(async (req, res) => {
      const orderId = extractParam(req.params["id"]);
      if (!orderId) {
        throw new DomainError("INVALID_INPUT", "Order id is required.", {
          httpStatus: 400,
          hint: "Pass a valid order id.",
        });
      }
      // Verify ownership before opening SSE headers (returns 404 for cross-user access).
      const initial = await orderService.trackOrder(req.auth!.userId, orderId);

      res.setHeader("content-type", "text/event-stream");
      res.setHeader("cache-control", "no-cache");
      res.setHeader("connection", "keep-alive");
      res.flushHeaders?.();

      const sendSnapshot = (payload: typeof initial) => {
        res.write(`event: order_status\ndata: ${JSON.stringify(payload)}\n\n`);
      };
      sendSnapshot(initial);

      if (initial.status === "DELIVERED" || initial.status === "CANCELLED") {
        res.end();
        return;
      }

      const interval = setInterval(() => {
        void orderService
          .trackOrder(req.auth!.userId, orderId)
          .then((snapshot) => {
            sendSnapshot(snapshot);
            if (snapshot.status === "DELIVERED" || snapshot.status === "CANCELLED") {
              clearInterval(interval);
              res.end();
            }
          })
          .catch(() => {
            clearInterval(interval);
            res.end();
          });
      }, 2000);

      req.on("close", () => {
        clearInterval(interval);
      });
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
