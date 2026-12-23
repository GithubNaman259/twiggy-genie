"use client";

import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/components/SessionProvider";
import { DATASET_CITIES, DIET_OPTIONS } from "@/lib/format";

export default function AuthPage() {
  const router = useRouter();
  const { refreshSession, startDemoSession } = useSession();

  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [diet, setDiet] = useState("veg");
  const [city, setCity] = useState("Bengaluru");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const endpoint = mode === "signup" ? "/api/auth/signup" : "/api/auth/login";
      const body =
        mode === "signup" ? { email, password, diet, city, budget: 500 } : { email, password };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Authentication failed.");
        return;
      }
      await refreshSession();
      router.push("/genie");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemo = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const ok = await startDemoSession(city);
      if (ok) router.push("/genie");
      else setError("Could not start demo session.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-14">
      <div className="card-surface p-7 shadow-soft">
        <h1 className="text-2xl font-bold text-ink">
          {mode === "login" ? "Welcome back" : "Create your Twiggy account"}
        </h1>
        <p className="mt-1 text-sm text-body">
          Your session token stays strictly inside an httpOnly cookie.
        </p>

        <div className="mt-5 grid grid-cols-2 rounded-lg bg-soft-canvas p-1">
          <button
            type="button"
            onClick={() => setMode("login")}
            className={`rounded-md py-2 text-sm font-semibold ${
              mode === "login" ? "bg-canvas text-ink shadow-card" : "text-body"
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => setMode("signup")}
            className={`rounded-md py-2 text-sm font-semibold ${
              mode === "signup" ? "bg-canvas text-ink shadow-card" : "text-body"
            }`}
          >
            Sign up
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="email" className="block text-xs font-bold uppercase tracking-wider text-body">
              Email
            </label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 h-12 w-full rounded-input border border-borderline px-3.5 text-sm text-ink focus:border-twiggy-orange focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="password" className="block text-xs font-bold uppercase tracking-wider text-body">
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 h-12 w-full rounded-input border border-borderline px-3.5 text-sm text-ink focus:border-twiggy-orange focus:outline-none"
            />
          </div>

          {mode === "signup" && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="signup-diet" className="block text-xs font-bold uppercase tracking-wider text-body">
                  Diet
                </label>
                <select
                  id="signup-diet"
                  value={diet}
                  onChange={(e) => setDiet(e.target.value)}
                  className="mt-1 h-12 w-full rounded-input border border-borderline bg-canvas px-3 text-sm text-ink"
                >
                  {DIET_OPTIONS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="signup-city" className="block text-xs font-bold uppercase tracking-wider text-body">
                  City
                </label>
                <select
                  id="signup-city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="mt-1 h-12 w-full rounded-input border border-borderline bg-canvas px-3 text-sm text-ink"
                >
                  {DATASET_CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-danger">{error}</p>
          )}

          <button type="submit" disabled={submitting} className="btn-primary h-12 w-full">
            {submitting ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
          </button>
        </form>

        <div className="mt-5 border-t border-borderline pt-5">
          <button
            type="button"
            disabled={submitting}
            onClick={handleDemo}
            className="btn-genie h-12 w-full"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            Try Demo Account (1 Click · Incognito Ready)
          </button>
        </div>
      </div>
    </div>
  );
}
