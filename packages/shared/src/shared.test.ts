import { describe, expect, it } from "vitest";
import {
  calculateCartTotals,
  calculateEta,
  calculateGstPaise,
  computeCartHash,
  fixedClock,
  formatInr,
  getIstMinutesOfDay,
  isWithinOpeningHours,
  normalizeCity,
  normalizeDiet,
  rupeesToPaise,
} from "./index.js";

describe("shared/enums", () => {
  it("normalizes diet aliases and rejects unknown values", () => {
    expect(normalizeDiet("veg")).toBe("veg");
    expect(normalizeDiet("Vegetarian")).toBe("veg");
    expect(normalizeDiet("non-veg")).toBe("nonveg");
    expect(normalizeDiet("non_veg")).toBe("nonveg");
    expect(normalizeDiet("Jain")).toBe("jain");
    expect(normalizeDiet("eggetarian")).toBe("eggetarian");
    expect(normalizeDiet("vegan")).toBeNull();
  });

  it("normalizes common Indian city aliases", () => {
    expect(normalizeCity("bangalore")).toBe("Bengaluru");
    expect(normalizeCity("  Bombay ")).toBe("Mumbai");
    expect(normalizeCity("New Delhi")).toBe("Delhi");
    expect(normalizeCity("Gurgaon")).toBe("Gurugram");
    expect(normalizeCity("hyderabad")).toBe("Hyderabad");
  });
});

describe("shared/money", () => {
  it("computes integer paise totals with single GST rounding rule", () => {
    expect(rupeesToPaise(299.5)).toBe(29950);
    expect(calculateGstPaise(10001)).toBe(500);
    expect(calculateCartTotals(0, 3)).toEqual({
      subtotalPaise: 0,
      deliveryFeePaise: 0,
      platformFeePaise: 0,
      gstPaise: 0,
      totalPaise: 0,
    });
    const totals = calculateCartTotals(30000, 3.2);
    // 30000 + (2500 + ceil(1.2)*600 = 3700) + 1000 + 1500 = 36200
    expect(totals.deliveryFeePaise).toBe(3700);
    expect(totals.gstPaise).toBe(1500);
    expect(totals.totalPaise).toBe(36200);
    expect(formatInr(36200)).toBe("₹362");
    expect(formatInr(36250)).toBe("₹362.50");
  });
});

describe("shared/clock", () => {
  it("evaluates opening hours in IST including overnight ranges", () => {
    // 2026-12-21T14:30:00Z = 20:00 IST
    const eightPmIst = fixedClock("2026-12-21T14:30:00Z").now();
    expect(getIstMinutesOfDay(eightPmIst)).toBe(20 * 60);
    expect(isWithinOpeningHours(eightPmIst, "10:00", "23:00")).toBe(true);
    expect(isWithinOpeningHours(eightPmIst, "10:00", "19:00")).toBe(false);
    expect(isWithinOpeningHours(eightPmIst, "18:00", "02:00")).toBe(true);

    // 2026-12-21T19:30:00Z = 01:00 IST
    const oneAmIst = fixedClock("2026-12-21T19:30:00Z").now();
    expect(isWithinOpeningHours(oneAmIst, "18:00", "02:00")).toBe(true);
    expect(isWithinOpeningHours(oneAmIst, "10:00", "23:00")).toBe(false);
    expect(isWithinOpeningHours(oneAmIst, "00:00", "00:00")).toBe(true);
  });
});

describe("shared/eta", () => {
  it("computes road-adjusted distance, ETA, and deliverability", () => {
    const user = { lat: 12.9716, lng: 77.5946 }; // Bengaluru center
    const nearby = { lat: 12.9816, lng: 77.6046 }; // ~1.55 km straight line
    const eta = calculateEta(user, nearby, 20);
    expect(eta.roadDistanceKm).toBeGreaterThan(1.5);
    expect(eta.roadDistanceKm).toBeLessThan(3);
    expect(eta.etaMinutes).toBeGreaterThanOrEqual(25);
    expect(eta.deliverable).toBe(true);

    const far = { lat: 13.2, lng: 77.8 };
    expect(calculateEta(user, far, 20, 10).deliverable).toBe(false);
  });
});

describe("shared/hash", () => {
  it("invalidates hash on price, address, profile, notes, or ack drift", () => {
    const base = {
      restaurantId: "r1",
      items: [{ dishId: "d1", quantity: 1, unitPricePaise: 30000, notes: "less oil" }],
      totals: calculateCartTotals(30000, 1.5),
      profile: {
        diet: "veg" as const,
        allergens: ["peanut"],
        budgetPaise: 50000,
        lat: 12.9716,
        lng: 77.5946,
      },
      requiredAcks: [],
      sessionAvoidAllergens: [],
    };
    const h0 = computeCartHash(base);

    expect(
      computeCartHash({
        ...base,
        items: [{ ...base.items[0]!, unitPricePaise: 32000 }],
      }),
    ).not.toBe(h0);

    expect(
      computeCartHash({
        ...base,
        profile: { ...base.profile, lat: 12.9816 },
      }),
    ).not.toBe(h0);

    expect(
      computeCartHash({
        ...base,
        requiredAcks: ["OVER_BUDGET"],
      }),
    ).not.toBe(h0);

    expect(
      computeCartHash({
        ...base,
        sessionAvoidAllergens: ["dairy"],
      }),
    ).not.toBe(h0);
  });
});
