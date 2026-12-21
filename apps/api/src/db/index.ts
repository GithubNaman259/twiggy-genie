/**
 * @module api/db
 * @requirement M1, M2
 * @why  Shared Postgres pool + Drizzle handle. Uses node-postgres (compatible with
 *       Neon, Supabase, and local Postgres with zero vendor lock-in).
 */

import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.js";

export type AppDb = NodePgDatabase<typeof schema>;

export function createDb(databaseUrl: string): { pool: pg.Pool; db: AppDb } {
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required to connect to Postgres.");
  }
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  return { pool, db: drizzle(pool, { schema }) };
}
