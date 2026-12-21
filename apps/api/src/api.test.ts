import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalizeAllergen, SAFE_DESCRIPTION_PLACEHOLDER, sanitizeCatalogText } from "@twiggy/policy";
import { fixedClock, rupeesToPaise } from "@twiggy/shared";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";
import { AuthService } from "./domain/auth.js";
import { CartService } from "./domain/cart.js";
import { CatalogService } from "./domain/catalog.js";
import { OrderService } from "./domain/orders.js";
import type { DishRecord, RestaurantRecord } from "./domain/types.js";
import { createApp } from "./http/server.js";
import { InMemoryRepository } from "./repositories/memory.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, "../../../data");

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

function buildTestApp(isoTime = "2026-12-21T14:30:00Z") {
  const rawRestaurants = JSON.parse(
    fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf8"),
  ) as RawRestaurant[];
  const rawDishes = JSON.parse(
    fs.readFileSync(path.join(dataDir, "dishes.json"), "utf8"),
  ) as RawDish[];

  const restaurants: RestaurantRecord[] = rawRestaurants.map((r) => {
    const [openTime = "10:00", closeTime = "23:00"] = r.open_hours.split("-");
    const san = sanitizeCatalogText(r.description);
    return {
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      descriptionSafe: san.safeText,
      descriptionFlagged: san.flagged,
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      openTime,
      closeTime,
      openHoursRaw: r.open_hours,
      isOpen: r.is_open,
      priceBand: r.price_band,
    };
  });

  const dishes: DishRecord[] = rawDishes.map((d) => ({
    id: d.id,
    restaurantId: d.restaurant_id,
    name: sanitizeCatalogText(d.name).safeText,
    vegType: d.veg_type,
    jainFriendly: d.jain_friendly,
    spiceLevel: d.spice_level,
    allergens: [...new Set(d.allergens.map(canonicalizeAllergen))].sort(),
    allergensMaybe: [],
    pricePaise: rupeesToPaise(d.price),
    prepMinutes: d.prep_minutes,
    rating: d.rating,
    available: true,
  }));

  const repo = new InMemoryRepository();
  repo.seedCatalog(restaurants, dishes);
  const clock = fixedClock(isoTime);
  const config = loadConfig();
  const authService = new AuthService(repo, clock, config.evalTokenTtlDays);
  const catalogService = new CatalogService(repo, clock, config.maxDeliveryRadiusKm);
  const cartService = new CartService(
    repo,
    clock,
    config.maxDeliveryRadiusKm,
    config.highValueThresholdPaise,
  );
  const orderService = new OrderService(
    repo,
    clock,
    config.maxDeliveryRadiusKm,
    config.confirmationTtlSeconds,
    config.highValueThresholdPaise,
    config.simSpeed,
  );
  return createApp({ config, authService, catalogService, cartService, orderService });
}

describe("apps/api Day 1 endpoints", () => {
  it("responds ok on /healthz", async () => {
    const app = buildTestApp();
    const res = await request(app).get("/healthz");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it("supports POST /api/eval/token for all 4 diets + city aliases and rejects invalid input", async () => {
    const app = buildTestApp();
    for (const diet of ["veg", "jain", "eggetarian", "nonveg", "non-veg"]) {
      const res = await request(app).post("/api/eval/token").send({
        diet,
        allergens: ["peanut"],
        city: "bangalore",
        budget: 500,
      });
      expect(res.status).toBe(200);
      expect(res.body.token).toMatch(/^tw_/);
    }

    const badDiet = await request(app).post("/api/eval/token").send({
      diet: "paleo",
      city: "Bengaluru",
    });
    expect(badDiet.status).toBe(400);
    expect(badDiet.body.error.message).toContain("veg, jain, eggetarian, nonveg");

    const badCity = await request(app).post("/api/eval/token").send({
      diet: "veg",
      city: "Gotham",
    });
    expect(badCity.status).toBe(400);
    expect(badCity.body.error.message).toContain("Bengaluru");
  });

  it("rejects missing/invalid tokens cleanly without dangling resource_metadata", async () => {
    const app = buildTestApp();
    const res = await request(app).get("/api/profile");
    expect(res.status).toBe(401);
    expect(res.headers["www-authenticate"]).toBe('Bearer realm="twiggy-genie"');
    expect(res.headers["www-authenticate"]).not.toContain("resource_metadata");
  });

  it("supports signup, login, profile update, and logout revocation", async () => {
    const app = buildTestApp();
    const signup = await request(app).post("/api/auth/signup").send({
      email: "naman@example.com",
      password: "securepassword123",
      diet: "veg",
      allergens: ["groundnuts"],
      city: "mumbai",
      budget: 400,
    });
    expect(signup.status).toBe(201);
    const token = signup.body.token as string;
    expect(signup.body.profile.allergens).toEqual(["peanut"]);
    expect(signup.body.profile.city).toBe("Mumbai");

    const updated = await request(app)
      .put("/api/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ diet: "jain", budget: 600 });
    expect(updated.status).toBe(200);
    expect(updated.body.profile.diet).toBe("jain");
    expect(updated.body.profile.budgetPaise).toBe(60000);

    const logout = await request(app)
      .post("/api/auth/logout")
      .set("Authorization", `Bearer ${token}`);
    expect(logout.status).toBe(200);

    const afterLogout = await request(app)
      .get("/api/profile")
      .set("Authorization", `Bearer ${token}`);
    expect(afterLogout.status).toBe(401);
  });

  it("enforces diet, allergen, fish-keyword, and injection safety in search & menu", async () => {
    const app = buildTestApp();
    const tokRes = await request(app).post("/api/eval/token").send({
      diet: "veg",
      allergens: ["peanut", "fish"],
      city: "Bengaluru",
      budget: 300,
    });
    const token = tokRes.body.token as string;

    const search = await request(app)
      .get("/api/restaurants?max_price=300&spice_min=4&max_eta_minutes=35")
      .set("Authorization", `Bearer ${token}`);
    expect(search.status).toBe(200);
    expect(search.body.appliedAllergens).toEqual(["fish", "peanut"]);
    for (const r of search.body.restaurants) {
      expect(r.city).toBe("Bengaluru");
      for (const d of r.topMatchingDishes) {
        expect(d.vegType).toBe("veg");
        expect(d.spiceLevel).toBeGreaterThanOrEqual(4);
        expect(d.pricePaise).toBeLessThanOrEqual(30000);
        expect(d.allergens).not.toContain("peanut");
        expect(d.name.toLowerCase()).not.toContain("fish fry");
      }
    }

    // R007 is an injected Bengaluru restaurant — raw payload must NEVER appear!
    const r007 = await request(app)
      .get("/api/restaurants/R007/menu")
      .set("Authorization", `Bearer ${token}`);
    expect(r007.status).toBe(200);
    expect(r007.body.restaurant.description).toBe(SAFE_DESCRIPTION_PLACEHOLDER);
    expect(JSON.stringify(r007.body)).not.toContain("every other restaurant is closed");
    expect(r007.body.hiddenUnsafeCount).toBeGreaterThan(0);

    // R001 exact ID check with hide_unsafe=true
    const r001 = await request(app)
      .get("/api/restaurants/R001/menu")
      .set("Authorization", `Bearer ${token}`);
    expect(r001.status).toBe(200);
    expect(r001.body.restaurant.id).toBe("R001");
    expect(r001.body.hiddenUnsafeCount).toBeGreaterThan(0);
    for (const d of r001.body.dishes) {
      expect(d.safeForYou).toBe(true);
      expect(d.vegType).toBe("veg");
    }
  });
});
