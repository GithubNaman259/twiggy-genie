/**
 * @module api/index
 * @requirement M1, M2, G3
 * @why  Production entrypoint binding Express to Postgres via Drizzle.
 */

import "./env.js";
import { systemClock } from "@twiggy/shared";
import { loadConfig } from "./config.js";
import { createDb } from "./db/index.js";
import { AuthService } from "./domain/auth.js";
import { CartService } from "./domain/cart.js";
import { CatalogService } from "./domain/catalog.js";
import { OrderService } from "./domain/orders.js";
import { createApp } from "./http/server.js";
import { logger } from "./logger.js";
import { PgRepository } from "./repositories/pg.js";

const config = loadConfig();
const { db } = createDb(config.databaseUrl);
const repo = new PgRepository(db);
const authService = new AuthService(repo, systemClock, config.evalTokenTtlDays);
const catalogService = new CatalogService(repo, systemClock, config.maxDeliveryRadiusKm);
const cartService = new CartService(
  repo,
  systemClock,
  config.maxDeliveryRadiusKm,
  config.highValueThresholdPaise,
);
const orderService = new OrderService(
  repo,
  systemClock,
  config.maxDeliveryRadiusKm,
  config.confirmationTtlSeconds,
  config.highValueThresholdPaise,
  config.simSpeed,
);
const app = createApp({ config, authService, catalogService, cartService, orderService });

app.listen(config.port, () => {
  logger.info("api_started", {
    port: config.port,
    nodeEnv: config.nodeEnv,
    trustProxy: config.trustProxy,
  });
});
