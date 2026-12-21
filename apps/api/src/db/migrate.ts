/**
 * @module api/db/migrate
 * @requirement M1, M2
 * @why  Idempotent SQL migration runner requiring no extra CLI tools (works on Neon,
 *       Supabase, and local Postgres).
 */

import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../config.js";
import { createDb } from "./index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main(): Promise<void> {
  const config = loadConfig();
  const { pool } = createDb(config.databaseUrl);
  try {
    const sqlPath = path.join(__dirname, "migrations", "0001_init.sql");
    // Fallback to src/ path if running compiled dist without copied .sql
    const resolved = fs.existsSync(sqlPath)
      ? sqlPath
      : path.resolve(__dirname, "../../src/db/migrations/0001_init.sql");
    const sql = fs.readFileSync(resolved, "utf8");
    await pool.query(sql);
    console.log("Migration 0001_init.sql applied successfully.");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
