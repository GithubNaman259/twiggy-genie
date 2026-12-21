/**
 * @module api/index
 * @requirement M1, M2
 * @why  Production entrypoint binding Express to Postgres via Drizzle.
 */

import "dotenv/config";
import { systemClock } from "@twiggy/shared";
import { loadConfig } from "./config.js";
import { createDb } from "./db/index.js";
import { AuthService } from "./domain/auth.js";
import { CatalogService } from "./domain/catalog.js";
import { createApp } from "./http/server.js";
import { logger } from "./logger.js";
import { PgRepository } from "./repositories/pg.js";

const config = loadConfig();
const { db } = createDb(config.databaseUrl);
const repo = new PgRepository(db);
const authService = new AuthService(repo, systemClock, config.evalTokenTtlDays);
const catalogService = new CatalogService(repo, systemClock, config.maxDeliveryRadiusKm);
const app = createApp({ config, authService, catalogService });

app.listen(config.port, () => {
  logger.info("api_started", {
    port: config.port,
    nodeEnv: config.nodeEnv,
    trustProxy: config.trustProxy,
  });
});
