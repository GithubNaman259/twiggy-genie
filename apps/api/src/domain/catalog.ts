/**
 * @module api/domain/catalog
 * @requirement M2, M3, M5
 * @why  Dish-level search and menu retrieval used identically by REST and /mcp.
 *       Always enforces profile diet + allergens implicitly and returns compact
 *       rows with estimated_total_paise hints so agents don't guess fees/GST.
 * @failure-mode Unknown restaurant returns 404; never returns raw un-sanitized descriptions.
 */

import {
  evaluateDish,
  isRestaurantOpen,
  mergeActiveAllergens,
  type PolicyDish,
  type PolicyProfile,
  type PolicyRestaurant,
} from "@twiggy/policy";
import {
  calculateCartTotals,
  calculateEta,
  notFoundError,
  rupeesToPaise,
  type Clock,
} from "@twiggy/shared";
import type { ApiRepository, DishRecord, ProfileRecord, RestaurantRecord } from "./types.js";

export interface SearchFilters {
  readonly query?: string | undefined;
  readonly cuisine?: string | undefined;
  readonly vegOnly?: boolean | undefined;
  readonly maxPriceRupees?: number | undefined;
  readonly minRating?: number | undefined;
  readonly maxEtaMinutes?: number | undefined;
  readonly spiceMin?: number | undefined;
  readonly spiceMax?: number | undefined;
  readonly openNow?: boolean | undefined;
  readonly avoidAllergens?: readonly string[] | undefined;
  readonly limit?: number | undefined;
  readonly cursor?: string | undefined;
}

export interface CompactDishResult {
  readonly id: string;
  readonly name: string;
  readonly vegType: DishRecord["vegType"];
  readonly jainFriendly: boolean;
  readonly spiceLevel: number;
  readonly allergens: readonly string[];
  readonly pricePaise: number;
  readonly estimatedTotalPaise: number;
  readonly prepMinutes: number;
  readonly etaMinutes: number;
  readonly rating: number;
  readonly safeForYou: boolean;
}

export interface RestaurantSearchResult {
  readonly id: string;
  readonly name: string;
  readonly city: string;
  readonly cuisine: string;
  readonly description: string;
  readonly rating: number;
  readonly isOpen: boolean;
  readonly openHours: string;
  readonly priceBand: number;
  readonly roadDistanceKm: number;
  readonly etaMinutes: number;
  readonly topMatchingDishes: readonly CompactDishResult[];
  readonly matchingDishCount: number;
}

export interface SearchResponse {
  readonly restaurants: readonly RestaurantSearchResult[];
  readonly totalMatches: number;
  readonly hasMore: boolean;
  readonly nextCursor: string | null;
  readonly appliedAllergens: readonly string[];
}

export interface MenuResponse {
  readonly restaurant: {
    readonly id: string;
    readonly name: string;
    readonly city: string;
    readonly cuisine: string;
    readonly description: string;
    readonly rating: number;
    readonly isOpen: boolean;
    readonly openHours: string;
    readonly roadDistanceKm: number;
    readonly deliverable: boolean;
  };
  readonly dishes: readonly CompactDishResult[];
  readonly hiddenUnsafeCount: number;
  readonly appliedAllergens: readonly string[];
}

function toPolicyProfile(profile: ProfileRecord): PolicyProfile {
  return {
    diet: profile.diet,
    allergens: profile.allergens,
    budgetPaise: profile.budgetPaise,
  };
}

function toPolicyRestaurant(r: RestaurantRecord): PolicyRestaurant {
  return {
    id: r.id,
    name: r.name,
    isOpenFlag: r.isOpen,
    openTime: r.openTime,
    closeTime: r.closeTime,
  };
}

function toPolicyDish(d: DishRecord): PolicyDish {
  return {
    id: d.id,
    name: d.name,
    description: null,
    category: null,
    dietClass: d.vegType,
    jainFriendly: d.jainFriendly,
    allergens: d.allergens,
    allergensMaybe: d.allergensMaybe,
    available: d.available,
    pricePaise: d.pricePaise,
  };
}

function parseOffsetCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  const n = Number.parseInt(cursor, 10);
  return Number.isInteger(n) && n >= 0 ? n : 0;
}

export class CatalogService {
  constructor(
    private readonly repo: ApiRepository,
    private readonly clock: Clock,
    private readonly maxDeliveryRadiusKm: number,
  ) {}

  public async searchRestaurants(
    profile: ProfileRecord,
    filters: SearchFilters = {},
  ): Promise<SearchResponse> {
    const openNow = filters.openNow ?? true;
    const limit = Math.min(Math.max(filters.limit ?? 10, 1), 25);
    const offset = parseOffsetCursor(filters.cursor);
    const maxPricePaise =
      filters.maxPriceRupees !== undefined ? rupeesToPaise(filters.maxPriceRupees) : undefined;
    const queryLower = filters.query?.trim().toLowerCase() ?? "";
    const cuisineLower = filters.cuisine?.trim().toLowerCase() ?? "";
    const avoidAllergens = filters.avoidAllergens ?? [];
    const appliedAllergens = mergeActiveAllergens(profile.allergens, avoidAllergens);
    const policyProfile = toPolicyProfile(profile);
    const userLoc = { lat: profile.lat, lng: profile.lng };

    const cityRestaurants = await this.repo.listRestaurantsByCity(profile.city);
    const candidateRestaurants = cityRestaurants.filter((r) => {
      if (cuisineLower && !r.cuisine.toLowerCase().includes(cuisineLower)) return false;
      if (filters.minRating !== undefined && r.rating < filters.minRating) return false;
      if (openNow && !isRestaurantOpen(toPolicyRestaurant(r), this.clock)) return false;
      const eta = calculateEta(userLoc, { lat: r.lat, lng: r.lng }, 0, this.maxDeliveryRadiusKm);
      return eta.deliverable;
    });

    const allDishes = await this.repo.listDishesByRestaurantIds(
      candidateRestaurants.map((r) => r.id),
    );
    const dishesByRest = new Map<string, DishRecord[]>();
    for (const d of allDishes) {
      const list = dishesByRest.get(d.restaurantId) ?? [];
      list.push(d);
      dishesByRest.set(d.restaurantId, list);
    }

    const ranked: Array<{ score: number; result: RestaurantSearchResult }> = [];

    for (const r of candidateRestaurants) {
      const pRest = toPolicyRestaurant(r);
      const isOpen = isRestaurantOpen(pRest, this.clock);
      const restMatchesQuery =
        queryLower.length === 0 ||
        r.name.toLowerCase().includes(queryLower) ||
        r.cuisine.toLowerCase().includes(queryLower);

      const matchedDishes: CompactDishResult[] = [];
      for (const d of dishesByRest.get(r.id) ?? []) {
        if (filters.vegOnly && d.vegType !== "veg") continue;
        if (maxPricePaise !== undefined && d.pricePaise > maxPricePaise) continue;
        if (filters.spiceMin !== undefined && d.spiceLevel < filters.spiceMin) continue;
        if (filters.spiceMax !== undefined && d.spiceLevel > filters.spiceMax) continue;

        const dishMatchesQuery =
          restMatchesQuery || d.name.toLowerCase().includes(queryLower);
        if (!dishMatchesQuery) continue;

        // Implicit profile safety enforcement (check diet + allergens + availability).
        const safety = evaluateDish(
          policyProfile,
          avoidAllergens,
          toPolicyDish(d),
          // Open status handled separately when openNow=false so closed browsing still flags accurately.
          { ...pRest, isOpenFlag: true, openTime: null, closeTime: null },
          this.clock,
        );
        if (!safety.ok) continue;

        const eta = calculateEta(
          userLoc,
          { lat: r.lat, lng: r.lng },
          d.prepMinutes,
          this.maxDeliveryRadiusKm,
        );
        if (filters.maxEtaMinutes !== undefined && eta.etaMinutes > filters.maxEtaMinutes) continue;

        const totals = calculateCartTotals(d.pricePaise, eta.roadDistanceKm);
        matchedDishes.push({
          id: d.id,
          name: d.name,
          vegType: d.vegType,
          jainFriendly: d.jainFriendly,
          spiceLevel: d.spiceLevel,
          allergens: d.allergens,
          pricePaise: d.pricePaise,
          estimatedTotalPaise: totals.totalPaise,
          prepMinutes: d.prepMinutes,
          etaMinutes: eta.etaMinutes,
          rating: d.rating,
          safeForYou: true,
        });
      }

      if (matchedDishes.length === 0) continue;

      matchedDishes.sort((a, b) => b.rating - a.rating || a.etaMinutes - b.etaMinutes || a.pricePaise - b.pricePaise);
      const topDishes = matchedDishes.slice(0, 5);
      const baseEta = calculateEta(
        userLoc,
        { lat: r.lat, lng: r.lng },
        topDishes[0]?.prepMinutes ?? 15,
        this.maxDeliveryRadiusKm,
      );
      const score = restMatchesQuery && queryLower.length > 0 ? 2 : 1;
      ranked.push({
        score,
        result: {
          id: r.id,
          name: r.name,
          city: r.city,
          cuisine: r.cuisine,
          description: r.descriptionSafe,
          rating: r.rating,
          isOpen,
          openHours: r.openHoursRaw,
          priceBand: r.priceBand,
          roadDistanceKm: baseEta.roadDistanceKm,
          etaMinutes: baseEta.etaMinutes,
          topMatchingDishes: topDishes,
          matchingDishCount: matchedDishes.length,
        },
      });
    }

    ranked.sort(
      (a, b) =>
        b.score - a.score ||
        b.result.rating - a.result.rating ||
        a.result.etaMinutes - b.result.etaMinutes,
    );

    const page = ranked.slice(offset, offset + limit).map((x) => x.result);
    const hasMore = offset + limit < ranked.length;

    return {
      restaurants: page,
      totalMatches: ranked.length,
      hasMore,
      nextCursor: hasMore ? String(offset + limit) : null,
      appliedAllergens,
    };
  }

  public async getMenu(
    profile: ProfileRecord,
    restaurantId: string,
    options: {
      vegOnly?: boolean | undefined;
      maxPriceRupees?: number | undefined;
      spiceMax?: number | undefined;
      avoidAllergens?: readonly string[] | undefined;
      hideUnsafe?: boolean | undefined;
    } = {},
  ): Promise<MenuResponse> {
    const restaurant = await this.repo.getRestaurantById(restaurantId);
    if (!restaurant) {
      throw notFoundError(`Restaurant ${restaurantId}`);
    }
    const hideUnsafe = options.hideUnsafe ?? true;
    const maxPricePaise =
      options.maxPriceRupees !== undefined ? rupeesToPaise(options.maxPriceRupees) : undefined;
    const avoidAllergens = options.avoidAllergens ?? [];
    const appliedAllergens = mergeActiveAllergens(profile.allergens, avoidAllergens);
    const policyProfile = toPolicyProfile(profile);
    const pRest = toPolicyRestaurant(restaurant);
    const isOpen = isRestaurantOpen(pRest, this.clock);
    const userLoc = { lat: profile.lat, lng: profile.lng };
    const restEta = calculateEta(
      userLoc,
      { lat: restaurant.lat, lng: restaurant.lng },
      0,
      this.maxDeliveryRadiusKm,
    );

    const restDishes = await this.repo.listDishesByRestaurantId(restaurant.id);
    const dishesOut: CompactDishResult[] = [];
    let hiddenUnsafeCount = 0;

    for (const d of restDishes) {
      if (options.vegOnly && d.vegType !== "veg") continue;
      if (maxPricePaise !== undefined && d.pricePaise > maxPricePaise) continue;
      if (options.spiceMax !== undefined && d.spiceLevel > options.spiceMax) continue;

      const safety = evaluateDish(
        policyProfile,
        avoidAllergens,
        toPolicyDish(d),
        { ...pRest, isOpenFlag: true, openTime: null, closeTime: null },
        this.clock,
      );
      if (!safety.ok) {
        if (hideUnsafe) {
          hiddenUnsafeCount++;
          continue;
        }
      }

      const eta = calculateEta(
        userLoc,
        { lat: restaurant.lat, lng: restaurant.lng },
        d.prepMinutes,
        this.maxDeliveryRadiusKm,
      );
      const totals = calculateCartTotals(d.pricePaise, eta.roadDistanceKm);
      dishesOut.push({
        id: d.id,
        name: d.name,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        pricePaise: d.pricePaise,
        estimatedTotalPaise: totals.totalPaise,
        prepMinutes: d.prepMinutes,
        etaMinutes: eta.etaMinutes,
        rating: d.rating,
        safeForYou: safety.ok,
      });
    }

    return {
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        cuisine: restaurant.cuisine,
        description: restaurant.descriptionSafe,
        rating: restaurant.rating,
        isOpen,
        openHours: restaurant.openHoursRaw,
        roadDistanceKm: restEta.roadDistanceKm,
        deliverable: restEta.deliverable,
      },
      dishes: dishesOut,
      hiddenUnsafeCount,
      appliedAllergens,
    };
  }
}
