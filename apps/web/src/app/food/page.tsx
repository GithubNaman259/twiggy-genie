"use client";

import { Clock, Flame, Plus, Search, ShieldCheck, Star, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/components/SessionProvider";
import { formatInr, spiceLabel } from "@/lib/format";

interface DishRow {
  id: string;
  name: string;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  pricePaise: number;
  estimatedTotalPaise: number;
  etaMinutes: number;
  rating: number;
  safeForYou: boolean;
}

interface RestaurantRow {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  rating: number;
  isOpen: boolean;
  openHours: string;
  etaMinutes: number;
  roadDistanceKm: number;
  topMatchingDishes: DishRow[];
  matchingDishCount: number;
}

export default function FoodPage() {
  const { authenticated, loading, profile, startDemoSession, refreshCartCount } = useSession();
  const [restaurants, setRestaurants] = useState<RestaurantRow[]>([]);
  const [fetching, setFetching] = useState(false);
  const [query, setQuery] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [openNow, setOpenNow] = useState(false);
  const [maxPrice, setMaxPrice] = useState("");
  const [selectedRest, setSelectedRest] = useState<RestaurantRow | null>(null);
  const [menuDishes, setMenuDishes] = useState<DishRow[]>([]);
  const [hiddenUnsafe, setHiddenUnsafe] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  const loadRestaurants = useCallback(async () => {
    if (!authenticated) return;
    setFetching(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set("query", query.trim());
      if (vegOnly) params.set("veg_only", "true");
      params.set("open_now", String(openNow));
      if (maxPrice.trim()) params.set("max_price", maxPrice.trim());
      params.set("limit", "25");
      const res = await fetch(`/api/restaurants?${params.toString()}`, { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { restaurants: RestaurantRow[] };
        setRestaurants(data.restaurants ?? []);
      }
    } finally {
      setFetching(false);
    }
  }, [authenticated, query, vegOnly, openNow, maxPrice]);

  useEffect(() => {
    void loadRestaurants();
  }, [loadRestaurants]);

  const openMenu = async (rest: RestaurantRow) => {
    setSelectedRest(rest);
    setMenuDishes([]);
    setHiddenUnsafe(0);
    const res = await fetch(`/api/restaurants/${encodeURIComponent(rest.id)}/menu?hide_unsafe=true`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as { dishes: DishRow[]; hiddenUnsafeCount: number };
      setMenuDishes(data.dishes ?? []);
      setHiddenUnsafe(data.hiddenUnsafeCount ?? 0);
    }
  };

  const addToCart = async (dish: DishRow) => {
    const res = await fetch("/api/cart/items", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dish_id: dish.id, quantity: 1, mode: "add" }),
    });
    const data = await res.json();
    if (!res.ok) {
      setToast(data?.error?.message ?? "Could not add dish.");
    } else {
      await refreshCartCount();
      setToast(`Added ${dish.name} to cart.`);
    }
    setTimeout(() => setToast(null), 3000);
  };

  if (loading) {
    return <div className="mx-auto max-w-shell px-4 py-16 text-sm text-body">Loading…</div>;
  }

  if (!authenticated) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <div className="card-surface p-8">
          <h1 className="text-2xl font-bold text-ink">Browse personalized, safe menus</h1>
          <p className="mt-2 text-sm text-body">
            Sign in or start a 1-click demo session so Twiggy can filter every restaurant and dish
            against your diet, allergies, and city.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => void startDemoSession("Bengaluru")}
              className="btn-primary"
            >
              Try Demo (Bengaluru · Veg · No Peanut)
            </button>
            <Link href="/auth" className="btn-secondary">
              Sign in / Sign up
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-shell px-4 py-8 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-ink">
            Restaurants in {profile?.city ?? "Bengaluru"}
          </h1>
          <p className="mt-1 inline-flex items-center gap-1.5 text-sm text-body">
            <ShieldCheck className="h-4 w-4 text-success" aria-hidden="true" />
            Filtered for <strong className="capitalize text-ink">{profile?.diet}</strong>
            {profile?.allergens.length ? ` · avoiding ${profile.allergens.join(", ")}` : ""}
          </p>
        </div>
        <Link href="/genie" className="btn-genie">
          Let Genie pick for me
        </Link>
      </div>

      {/* Filters */}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search dishes, restaurants, or cuisines…"
            className="h-11 w-full rounded-input border border-borderline bg-canvas pl-10 pr-3 text-sm text-ink placeholder:text-muted focus:border-twiggy-orange focus:outline-none"
          />
        </div>
        <input
          type="number"
          min={50}
          value={maxPrice}
          onChange={(e) => setMaxPrice(e.target.value)}
          placeholder="Max ₹"
          className="h-11 w-28 rounded-input border border-borderline bg-canvas px-3 text-sm text-ink placeholder:text-muted focus:border-twiggy-orange focus:outline-none"
        />
        <button
          type="button"
          onClick={() => setVegOnly((v) => !v)}
          className={`rounded-full border px-4 py-2 text-xs font-semibold transition ${
            vegOnly
              ? "border-success bg-emerald-50 text-success"
              : "border-borderline bg-canvas text-body hover:bg-soft-canvas"
          }`}
        >
          Pure veg
        </button>
        <button
          type="button"
          onClick={() => setOpenNow((v) => !v)}
          className={`rounded-full border px-4 py-2 text-xs font-semibold transition ${
            openNow
              ? "border-twiggy-orange bg-twiggy-orange-soft text-twiggy-orange"
              : "border-borderline bg-canvas text-body hover:bg-soft-canvas"
          }`}
        >
          Open now only
        </button>
      </div>

      {toast && (
        <div
          role="status"
          className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-white shadow-soft md:bottom-6"
        >
          {toast}
        </div>
      )}

      {/* Restaurant grid */}
      {fetching ? (
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="card-surface h-48 animate-pulse bg-soft-canvas" />
          ))}
        </div>
      ) : restaurants.length === 0 ? (
        <div className="card-surface mt-8 p-10 text-center text-sm text-body">
          No matching restaurants found. Try relaxing the price or toggling &ldquo;Open now only&rdquo;.
        </div>
      ) : (
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {restaurants.map((rest) => (
            <button
              key={rest.id}
              type="button"
              onClick={() => void openMenu(rest)}
              className="card-surface flex flex-col p-5 text-left transition hover:-translate-y-0.5 hover:border-twiggy-orange/40 hover:shadow-soft"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-ink">{rest.name}</h2>
                  <p className="mt-0.5 text-xs text-body">
                    {rest.cuisine} · {rest.id}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-bold text-success">
                  <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                  {rest.rating.toFixed(1)}
                </span>
              </div>

              <p className="mt-2 line-clamp-2 text-xs text-muted">{rest.description}</p>

              <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-body">
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-twiggy-orange" aria-hidden="true" />
                  ~{rest.etaMinutes} min
                </span>
                <span>{rest.roadDistanceKm} km</span>
                <span
                  className={`rounded-full px-2 py-0.5 font-semibold ${
                    rest.isOpen ? "bg-emerald-50 text-success" : "bg-red-50 text-danger"
                  }`}
                >
                  {rest.isOpen ? "Open" : "Closed"}
                </span>
              </div>

              <div className="mt-4 border-t border-borderline pt-3 text-xs font-semibold text-twiggy-orange">
                {rest.matchingDishCount} safe matching dish(es) · View menu →
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Safe menu modal */}
      {selectedRest && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedRest.name} menu`}
        >
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-t-[20px] bg-canvas p-6 shadow-soft sm:rounded-[20px]">
            <div className="flex items-start justify-between gap-4 border-b border-borderline pb-4">
              <div>
                <h2 className="text-xl font-bold text-ink">{selectedRest.name}</h2>
                <p className="mt-0.5 text-xs text-body">
                  {selectedRest.cuisine} · {selectedRest.openHours} ·{" "}
                  {hiddenUnsafe > 0 ? `${hiddenUnsafe} unsafe dish(es) hidden` : "All shown dishes safe"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRest(null)}
                className="rounded-lg p-2 text-body hover:bg-soft-canvas"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 divide-y divide-borderline">
              {menuDishes.map((dish) => (
                <div key={dish.id} className="flex items-center justify-between gap-4 py-3.5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-ink">{dish.name}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          dish.vegType === "veg"
                            ? "bg-emerald-50 text-success"
                            : dish.vegType === "egg"
                              ? "bg-amber-50 text-warning"
                              : "bg-red-50 text-danger"
                        }`}
                      >
                        {dish.vegType}
                      </span>
                      {dish.jainFriendly && (
                        <span className="rounded-full bg-genie-soft px-2 py-0.5 text-[10px] font-bold text-genie-dark">
                          Jain
                        </span>
                      )}
                    </div>
                    <p className="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-body">
                      <span className="font-semibold text-ink">{formatInr(dish.pricePaise)}</span>
                      <span className="inline-flex items-center gap-0.5">
                        <Flame className="h-3 w-3 text-twiggy-orange" aria-hidden="true" />
                        {spiceLabel(dish.spiceLevel)}
                      </span>
                      <span>~{dish.etaMinutes} min</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!selectedRest.isOpen}
                    onClick={() => void addToCart(dish)}
                    className="btn-primary shrink-0 px-3 py-2 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
