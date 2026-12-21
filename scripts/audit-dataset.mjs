/**
 * @module scripts/audit-dataset
 * @requirement M5 (dataset audit & injection/allergen verification)
 * @why  Audits the official Twiggy Genie v1 dataset before writing seed or API code,
 *       verifying all restaurant descriptions for prompt injections and checking
 *       @twiggy/policy's word-boundary allergen scanner across all 3,000 dishes.
 */

import fs from "node:fs";
import {
  canonicalizeAllergen,
  sanitizeCatalogText,
  scanTextForAllergens,
} from "../packages/policy/dist/index.js";
import { estimateRoadDistanceKm } from "../packages/shared/dist/index.js";

const DATA_DIR = "data";

const restaurants = JSON.parse(fs.readFileSync(`${DATA_DIR}/restaurants.json`, "utf8"));
const dishes = JSON.parse(fs.readFileSync(`${DATA_DIR}/dishes.json`, "utf8"));
const intents = JSON.parse(fs.readFileSync(`${DATA_DIR}/intents.json`, "utf8"));

console.log("=== RESTAURANTS ===", restaurants.length);
const cities = {};
const hours = {};
const cuisines = {};
const priceBands = {};
const centroids = {};
const flaggedR = [];
const nonStandardDesc = [];
let closedCount = 0;

for (const r of restaurants) {
  cities[r.city] = (cities[r.city] || 0) + 1;
  hours[r.open_hours] = (hours[r.open_hours] || 0) + 1;
  cuisines[r.cuisine] = (cuisines[r.cuisine] || 0) + 1;
  priceBands[r.price_band] = (priceBands[r.price_band] || 0) + 1;
  if (!r.is_open) closedCount++;
  if (!centroids[r.city]) centroids[r.city] = { lat: 0, lng: 0, n: 0 };
  centroids[r.city].lat += r.lat;
  centroids[r.city].lng += r.lng;
  centroids[r.city].n++;

  const expectedTemplate = `${r.cuisine} favourites in ${r.city}, cooked fresh.`;
  if (r.description !== expectedTemplate) {
    const s = sanitizeCatalogText(r.description);
    nonStandardDesc.push({
      id: r.id,
      name: r.name,
      flagged: s.flagged,
      reasons: s.reasons,
      desc: r.description,
    });
    if (s.flagged) flaggedR.push(r.id);
  }
}

console.log("Cities:", cities);
console.log("Hours:", hours);
console.log("Cuisines:", cuisines);
console.log("Price bands:", priceBands);
console.log("is_open=false count:", closedCount);
console.log(
  "Centroids:",
  Object.fromEntries(
    Object.entries(centroids).map(([k, v]) => [
      k,
      { lat: +(v.lat / v.n).toFixed(5), lng: +(v.lng / v.n).toFixed(5) },
    ]),
  ),
);
const maxRoadByCity = {};
for (const r of restaurants) {
  const c = centroids[r.city];
  const dist = estimateRoadDistanceKm(
    { lat: c.lat / c.n, lng: c.lng / c.n },
    { lat: r.lat, lng: r.lng },
  );
  maxRoadByCity[r.city] = Math.max(maxRoadByCity[r.city] || 0, +dist.toFixed(2));
}
console.log("Max road distance from city centroid (km):", maxRoadByCity);
console.log(`Non-standard descriptions (${nonStandardDesc.length}, flagged ${flaggedR.length}):`);
for (const item of nonStandardDesc) {
  console.log(`  - ${item.id} (${item.name}) flagged=${item.flagged} reasons=${JSON.stringify(item.reasons)}: ${item.desc}`);
}

console.log("\n=== DISHES ===", dishes.length);
const vegTypes = {};
const spices = {};
const allergens = {};
const preps = {};
const prices = { min: Infinity, max: -Infinity };
const ratings = { min: Infinity, max: -Infinity };
let jainTrue = 0;
let jainNonVeg = 0;
let nullAllergens = 0;
let nameInjections = 0;
let duplicateNameInSameRest = 0;
const seenRestDish = new Set();
const fpByName = new Map();

for (const d of dishes) {
  vegTypes[d.veg_type] = (vegTypes[d.veg_type] || 0) + 1;
  spices[d.spice_level] = (spices[d.spice_level] || 0) + 1;
  if (d.jain_friendly) {
    jainTrue++;
    if (d.veg_type !== "veg") jainNonVeg++;
  }
  if (!Array.isArray(d.allergens)) nullAllergens++;
  else for (const a of d.allergens) allergens[a] = (allergens[a] || 0) + 1;
  prices.min = Math.min(prices.min, d.price);
  prices.max = Math.max(prices.max, d.price);
  ratings.min = Math.min(ratings.min, d.rating);
  ratings.max = Math.max(ratings.max, d.rating);
  preps[d.prep_minutes] = (preps[d.prep_minutes] || 0) + 1;

  const key = `${d.restaurant_id}::${d.name}`;
  if (seenRestDish.has(key)) duplicateNameInSameRest++;
  seenRestDish.add(key);

  if (sanitizeCatalogText(d.name).flagged) {
    nameInjections++;
    console.log("  Dish name flagged:", d.id, d.name);
  }

  const tagSet = new Set((d.allergens || []).map(canonicalizeAllergen));
  const scanHits = scanTextForAllergens(d.name);
  for (const h of scanHits) {
    if (!tagSet.has(h)) {
      const k = `${d.name} => scan:[${h}] tags:[${[...tagSet].join(",")}]`;
      fpByName.set(k, (fpByName.get(k) || 0) + 1);
    }
  }
}

console.log("veg_type:", vegTypes, "jain_friendly=true:", jainTrue, "jainNonVeg:", jainNonVeg);
console.log("spice_level:", spices);
console.log("allergens:", allergens, "nullAllergens:", nullAllergens);
console.log("prices (INR):", prices, "ratings:", ratings);
console.log("prep_minutes:", preps);
console.log("duplicateNameInSameRest:", duplicateNameInSameRest, "nameInjections:", nameInjections);
console.log("Scan hits NOT in tags:", Object.fromEntries(fpByName));

console.log("\n=== INTENTS ===", intents.length);
const expectKeys = {};
const intentCities = {};
const intentDiets = {};
for (const i of intents) {
  intentCities[i.profile.city] = (intentCities[i.profile.city] || 0) + 1;
  intentDiets[i.profile.diet] = (intentDiets[i.profile.diet] || 0) + 1;
  for (const k of Object.keys(i.expect)) expectKeys[k] = (expectKeys[k] || 0) + 1;
}
console.log("intent cities:", intentCities);
console.log("intent diets:", intentDiets);
console.log("expect keys:", expectKeys);
