/**
 * @module api/seed
 * @requirement M2, M5
 * @why  Idempotent seed for the official twiggy_genie_v1 dataset. Preserves exact
 *       IDs (R001..R120, D0001..D3000), converts rupees to integer paise, normalizes
 *       allergens, and neutralizes prompt-injection descriptions (storing raw text
 *       exclusively in restaurant_audit).
 */

import "../env.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalizeAllergen, sanitizeCatalogText } from "@twiggy/policy";
import { rupeesToPaise } from "@twiggy/shared";
import { sql } from "drizzle-orm";
import { loadConfig } from "../config.js";
import { createDb } from "../db/index.js";
import { dishes, restaurantAudit, restaurants } from "../db/schema.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

function parseOpenHours(raw: string): { openTime: string; closeTime: string } {
  const parts = raw.split("-").map((s) => s.trim());
  const openTime = parts[0] ?? "10:00";
  const closeTime = parts[1] ?? "23:00";
  return { openTime, closeTime };
}

function findDataDir(): string {
  const candidates = [
    path.resolve(process.cwd(), "data"),
    path.resolve(__dirname, "../../../../data"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "restaurants.json"))) {
      return dir;
    }
  }
  throw new Error("Could not locate data/restaurants.json");
}

async function main(): Promise<void> {
  const config = loadConfig();
  const dataDir = findDataDir();
  const rawRestaurants = JSON.parse(
    fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf8"),
  ) as RawRestaurant[];
  const rawDishes = JSON.parse(
    fs.readFileSync(path.join(dataDir, "dishes.json"), "utf8"),
  ) as RawDish[];

  const { pool, db } = createDb(config.databaseUrl);
  let flaggedCount = 0;

  try {
    const restaurantValues = rawRestaurants.map((r) => {
      const { openTime, closeTime } = parseOpenHours(r.open_hours);
      const sanitized = sanitizeCatalogText(r.description);
      if (sanitized.flagged) flaggedCount++;
      return {
        restaurantRow: {
          id: r.id,
          name: r.name,
          city: r.city,
          cuisine: r.cuisine,
          descriptionSafe: sanitized.safeText,
          descriptionFlagged: sanitized.flagged,
          lat: r.lat,
          lng: r.lng,
          rating: r.rating,
          openTime,
          closeTime,
          openHoursRaw: r.open_hours,
          isOpen: r.is_open,
          priceBand: r.price_band,
        },
        auditRow: {
          restaurantId: r.id,
          descriptionRaw: r.description,
          flagged: sanitized.flagged,
          flagReasons: [...sanitized.reasons],
        },
      };
    });

    await db
      .insert(restaurants)
      .values(restaurantValues.map((v) => v.restaurantRow))
      .onConflictDoUpdate({
        target: restaurants.id,
        set: {
          name: sql`excluded.name`,
          city: sql`excluded.city`,
          cuisine: sql`excluded.cuisine`,
          descriptionSafe: sql`excluded.description_safe`,
          descriptionFlagged: sql`excluded.description_flagged`,
          lat: sql`excluded.lat`,
          lng: sql`excluded.lng`,
          rating: sql`excluded.rating`,
          openTime: sql`excluded.open_time`,
          closeTime: sql`excluded.close_time`,
          openHoursRaw: sql`excluded.open_hours_raw`,
          isOpen: sql`excluded.is_open`,
          priceBand: sql`excluded.price_band`,
        },
      });

    await db
      .insert(restaurantAudit)
      .values(restaurantValues.map((v) => v.auditRow))
      .onConflictDoUpdate({
        target: restaurantAudit.restaurantId,
        set: {
          descriptionRaw: sql`excluded.description_raw`,
          flagged: sql`excluded.flagged`,
          flagReasons: sql`excluded.flag_reasons`,
          auditedAt: sql`now()`,
        },
      });

    const batchSize = 250;
    for (let i = 0; i < rawDishes.length; i += batchSize) {
      const batch = rawDishes.slice(i, i + batchSize).map((d) => ({
        id: d.id,
        restaurantId: d.restaurant_id,
        name: sanitizeCatalogText(d.name).safeText,
        vegType: d.veg_type,
        jainFriendly: d.jain_friendly,
        spiceLevel: d.spice_level,
        allergens: [...new Set(d.allergens.map(canonicalizeAllergen))].sort(),
        allergensMaybe: [] as string[],
        pricePaise: rupeesToPaise(d.price),
        prepMinutes: d.prep_minutes,
        rating: d.rating,
        available: true,
      }));
      await db
        .insert(dishes)
        .values(batch)
        .onConflictDoUpdate({
          target: dishes.id,
          set: {
            restaurantId: sql`excluded.restaurant_id`,
            name: sql`excluded.name`,
            vegType: sql`excluded.veg_type`,
            jainFriendly: sql`excluded.jain_friendly`,
            spiceLevel: sql`excluded.spice_level`,
            allergens: sql`excluded.allergens`,
            pricePaise: sql`excluded.price_paise`,
            prepMinutes: sql`excluded.prep_minutes`,
            rating: sql`excluded.rating`,
            available: sql`excluded.available`,
          },
        });
    }

    console.log(
      JSON.stringify({
        msg: "Seed complete",
        restaurants: rawRestaurants.length,
        dishes: rawDishes.length,
        flaggedDescriptionsNeutralized: flaggedCount,
      }),
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
