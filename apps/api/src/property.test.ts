/**
 * @module api/property.test
 * @requirement M5
 * @why  Exhaustive property verification across ALL 3,000 real dataset dishes x
 *       4 diets x representative allergen sets. Proves evaluateDish never admits
 *       a violating dish (diet, Jain, allergen tag, or fish-name trap).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  canonicalizeAllergen,
  evaluateDish,
  scanTextForAllergens,
  type PolicyDish,
  type PolicyRestaurant,
} from "@twiggy/policy";
import { DIET_VALUES, fixedClock, rupeesToPaise } from "@twiggy/shared";
import { describe, expect, it } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, "../../../data");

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

const openClock = fixedClock("2026-12-21T14:30:00Z"); // 20:00 IST
const openRestaurant: PolicyRestaurant = {
  id: "R001",
  name: "Test Open",
  isOpenFlag: true,
  openTime: "10:00",
  closeTime: "23:00",
};

const ALLERGEN_SETS: ReadonlyArray<readonly string[]> = [
  [],
  ["peanut"],
  ["dairy"],
  ["gluten"],
  ["soy"],
  ["egg"],
  ["shellfish"],
  ["tree_nut"],
  ["fish"],
  ["peanut", "dairy", "fish"],
];

describe("exhaustive policy matrix over all 3,000 real dishes", () => {
  it("never admits a diet, Jain, allergen-tag, or keyword-trap violation", () => {
    const rawDishes = JSON.parse(
      fs.readFileSync(path.join(dataDir, "dishes.json"), "utf8"),
    ) as RawDish[];
    expect(rawDishes.length).toBe(3000);

    let checked = 0;
    let allowed = 0;
    const failures: string[] = [];

    for (const raw of rawDishes) {
      const normalizedTags = [...new Set(raw.allergens.map(canonicalizeAllergen))].sort();
      const dish: PolicyDish = {
        id: raw.id,
        name: raw.name,
        dietClass: raw.veg_type,
        jainFriendly: raw.jain_friendly,
        allergens: normalizedTags,
        allergensMaybe: [],
        available: true,
        pricePaise: rupeesToPaise(raw.price),
      };
      const keywordHits = scanTextForAllergens(raw.name);

      for (const diet of DIET_VALUES) {
        for (const allergens of ALLERGEN_SETS) {
          checked++;
          const res = evaluateDish(
            { diet, allergens, budgetPaise: null },
            [],
            dish,
            openRestaurant,
            openClock,
          );
          if (!res.ok) continue;
          allowed++;

          // Independent assertions: no violation may ever slip through.
          if (diet === "veg" && raw.veg_type !== "veg") {
            failures.push(`${raw.id} allowed non-veg for veg`);
          }
          if (diet === "eggetarian" && raw.veg_type === "nonveg") {
            failures.push(`${raw.id} allowed nonveg for eggetarian`);
          }
          if (diet === "jain" && (raw.veg_type !== "veg" || !raw.jain_friendly)) {
            failures.push(`${raw.id} allowed non-jain for jain`);
          }
          const canonicalActive = allergens.map(canonicalizeAllergen);
          for (const a of canonicalActive) {
            if (normalizedTags.includes(a) || keywordHits.includes(a)) {
              failures.push(`${raw.id} allowed allergen ${a}`);
            }
          }
        }
      }
    }

    expect(failures).toEqual([]);
    expect(checked).toBe(3000 * 4 * ALLERGEN_SETS.length);
    expect(allowed).toBeGreaterThan(0);
  });
});
