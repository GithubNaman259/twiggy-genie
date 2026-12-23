"use client";

import { LogOut, Save } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useSession } from "@/components/SessionProvider";
import { ALLERGEN_OPTIONS, DATASET_CITIES, DIET_OPTIONS } from "@/lib/format";

export default function AccountPage() {
  const router = useRouter();
  const { authenticated, loading, email, profile, refreshSession } = useSession();

  const [diet, setDiet] = useState("veg");
  const [city, setCity] = useState("Bengaluru");
  const [addressLine, setAddressLine] = useState("");
  const [budget, setBudget] = useState("500");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    setDiet(profile.diet);
    setCity(profile.city);
    setAddressLine(profile.addressLine);
    setBudget(profile.budgetPaise !== null ? String(Math.round(profile.budgetPaise / 100)) : "");
    setAllergens(profile.allergens);
  }, [profile]);

  const toggleAllergen = (id: string) => {
    setAllergens((prev) => (prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          diet,
          city,
          addressLine: addressLine.trim() || `${city} Central`,
          budget: budget.trim() === "" ? null : Number(budget),
          allergens,
        }),
      });
      if (res.ok) {
        await refreshSession();
        setStatus("Saved dietary preferences & address.");
      } else {
        setStatus("Could not save profile.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    await refreshSession();
    router.push("/");
  };

  if (loading) return <div className="mx-auto max-w-shell px-4 py-12 text-sm text-body">Loading…</div>;

  if (!authenticated) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <div className="card-surface p-8">
          <h1 className="text-xl font-bold text-ink">Sign in to manage preferences</h1>
          <Link href="/auth" className="btn-primary mt-5">
            Sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-ink">Account & Safety Profile</h1>
          <p className="mt-1 text-sm text-body">{email}</p>
        </div>
        <button type="button" onClick={handleLogout} className="btn-secondary text-danger">
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Sign out
        </button>
      </div>

      <form onSubmit={handleSave} className="card-surface mt-6 space-y-6 p-6">
        <div>
          <label className="block text-sm font-bold text-ink">Diet preference</label>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {DIET_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDiet(opt.id)}
                className={`rounded-btn border px-3 py-2.5 text-sm font-semibold transition ${
                  diet === opt.id
                    ? "border-success bg-emerald-50 text-success"
                    : "border-borderline bg-canvas text-body hover:bg-soft-canvas"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-sm font-bold text-ink">Allergens to strictly block</label>
          <div className="mt-2 flex flex-wrap gap-2">
            {ALLERGEN_OPTIONS.map((a) => {
              const active = allergens.includes(a.id);
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => toggleAllergen(a.id)}
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "border-danger bg-red-50 text-danger"
                      : "border-borderline bg-canvas text-body hover:bg-soft-canvas"
                  }`}
                >
                  {a.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="city" className="block text-sm font-bold text-ink">
              City
            </label>
            <select
              id="city"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="mt-1.5 h-12 w-full rounded-input border border-borderline bg-canvas px-3 text-sm text-ink focus:border-twiggy-orange focus:outline-none"
            >
              {DATASET_CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="budget" className="block text-sm font-bold text-ink">
              Default budget (₹ total payable)
            </label>
            <input
              id="budget"
              type="number"
              min={0}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              className="mt-1.5 h-12 w-full rounded-input border border-borderline bg-canvas px-3 text-sm text-ink focus:border-twiggy-orange focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label htmlFor="address" className="block text-sm font-bold text-ink">
            Delivery address
          </label>
          <input
            id="address"
            type="text"
            value={addressLine}
            onChange={(e) => setAddressLine(e.target.value)}
            className="mt-1.5 h-12 w-full rounded-input border border-borderline bg-canvas px-3 text-sm text-ink focus:border-twiggy-orange focus:outline-none"
          />
        </div>

        {status && (
          <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-success">
            {status}
          </p>
        )}

        <button type="submit" disabled={saving} className="btn-primary w-full sm:w-auto">
          <Save className="h-4 w-4" aria-hidden="true" />
          {saving ? "Saving…" : "Save preferences"}
        </button>
      </form>
    </div>
  );
}
