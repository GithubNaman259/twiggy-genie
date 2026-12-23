"use client";

import {
  ArrowRight,
  Lock,
  Search,
  ShieldCheck,
  Sparkles,
  UtensilsCrossed,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/components/SessionProvider";

const EXAMPLE_PROMPTS = [
  "Something spicy under ₹300, no peanuts, arrives in 30 min",
  "Light Jain lunch under ₹250",
  "Order 10 paneer biryanis for the office",
  "Bina soy ke Chinese dinner chahiye",
];

export default function HomePage() {
  const router = useRouter();
  const { authenticated, startDemoSession } = useSession();
  const [query, setQuery] = useState("");
  const [startingDemo, setStartingDemo] = useState(false);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      router.push("/genie");
      return;
    }
    router.push(`/genie?prompt=${encodeURIComponent(trimmed)}`);
  };

  const handleTryDemo = async () => {
    setStartingDemo(true);
    try {
      const ok = await startDemoSession("Bengaluru");
      if (ok) router.push("/genie");
    } finally {
      setStartingDemo(false);
    }
  };

  return (
    <div>
      {/* Hero section */}
      <section className="border-b border-borderline bg-gradient-to-br from-twiggy-orange-soft/60 via-canvas to-genie-soft/60">
        <div className="mx-auto grid max-w-shell items-center gap-10 px-4 py-12 sm:px-8 lg:grid-cols-12 lg:py-20">
          <div className="lg:col-span-7">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-genie-soft px-3.5 py-1 text-xs font-semibold text-genie-dark">
              <Sparkles className="h-3.5 w-3.5 text-genie-purple" aria-hidden="true" />
              Powered by Twiggy MCP · Guardrails enforced in code
            </span>

            <h1 className="mt-5 text-[34px] font-extrabold leading-[1.12] tracking-tight text-ink sm:text-[46px]">
              Your city, made easier.
            </h1>
            <p className="mt-3 max-w-xl text-base leading-relaxed text-body sm:text-lg">
              Food from 120 restaurants across 6 cities — ordered naturally with{" "}
              <span className="font-semibold text-genie-purple">Genie</span>, backed by strict
              diet, allergen, budget, and confirmation guardrails.
            </p>

            {/* Universal search / ask Genie bar */}
            <form
              onSubmit={handleSearch}
              className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:items-center"
            >
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Ask Genie: spicy veg under ₹300, no peanuts…"
                  aria-label="Search food or ask Genie"
                  className="h-[52px] w-full rounded-input border border-borderline bg-canvas pl-11 pr-4 text-sm text-ink placeholder:text-muted shadow-card focus:border-genie-purple focus:outline-none focus:ring-2 focus:ring-genie-purple/20"
                />
              </div>
              <button type="submit" className="btn-genie h-[52px] shrink-0 px-6">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                Ask Genie
              </button>
            </form>

            {/* Quick prompt chips */}
            <div className="mt-4 flex flex-wrap gap-2">
              {EXAMPLE_PROMPTS.map((prompt) => (
                <Link
                  key={prompt}
                  href={`/genie?prompt=${encodeURIComponent(prompt)}`}
                  className="rounded-full border border-borderline bg-canvas px-3 py-1.5 text-xs font-medium text-body transition hover:border-genie-purple/40 hover:bg-genie-soft hover:text-genie-dark"
                >
                  {prompt}
                </Link>
              ))}
            </div>
          </div>

          {/* Genie Signature Feature Card */}
          <div className="lg:col-span-5">
            <div className="rounded-[20px] border border-genie-purple/20 bg-genie-soft/70 p-6 shadow-soft sm:p-7">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 rounded-full bg-genie-purple px-3 py-1 text-xs font-bold text-white">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  GENIE AI
                </span>
                <span className="text-xs font-semibold text-genie-dark">Remote MCP</span>
              </div>
              <h2 className="mt-4 text-2xl font-bold leading-snug text-genie-dark">
                Can&apos;t decide? Just tell Genie.
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-body">
                Describe cravings, spice level, ETA, budget, and allergies in plain English or
                Hinglish. Genie searches real menus, edits your cart, and always shows the exact
                total before you confirm.
              </p>

              <div className="mt-5 space-y-2.5 rounded-card border border-genie-purple/15 bg-canvas p-4 text-xs">
                <div className="flex items-center justify-between text-ink">
                  <span className="font-semibold">Diet & allergen check</span>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-success">
                    Enforced in code
                  </span>
                </div>
                <div className="flex items-center justify-between text-ink">
                  <span className="font-semibold">Orders above ₹2,000</span>
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-warning">
                    2nd confirmation
                  </span>
                </div>
                <div className="flex items-center justify-between text-ink">
                  <span className="font-semibold">Prompt-injection defense</span>
                  <span className="rounded-full bg-genie-soft px-2 py-0.5 font-semibold text-genie-dark">
                    8/8 neutralized
                  </span>
                </div>
              </div>

              <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
                {authenticated ? (
                  <Link href="/genie" className="btn-genie flex-1">
                    Open Genie <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={handleTryDemo}
                    disabled={startingDemo}
                    className="btn-genie flex-1"
                  >
                    {startingDemo ? "Starting demo…" : "Try Demo in 1 Click"}
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
                <Link href="/food" className="btn-secondary">
                  Browse Food
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main service discovery cards */}
      <section className="mx-auto max-w-shell px-4 py-14 sm:px-8">
        <div className="grid gap-6 md:grid-cols-2">
          <Link
            href="/food"
            className="card-surface group flex flex-col justify-between p-7 transition duration-200 hover:-translate-y-0.5 hover:border-twiggy-orange/40 hover:shadow-soft"
          >
            <div>
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-twiggy-orange-soft text-twiggy-orange">
                <UtensilsCrossed className="h-6 w-6" aria-hidden="true" />
              </span>
              <h2 className="mt-5 text-2xl font-bold text-ink">Food Discovery</h2>
              <p className="mt-2 text-sm leading-relaxed text-body">
                Explore 120 restaurants and 3,000 dishes across Bengaluru, Mumbai, Delhi,
                Hyderabad, Pune, and Chennai — filtered automatically to your diet and allergies.
              </p>
            </div>
            <span className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-twiggy-orange group-hover:gap-2.5 transition-all">
              Explore food <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </span>
          </Link>

          <Link
            href="/genie"
            className="group flex flex-col justify-between rounded-card border border-genie-purple/30 bg-genie-soft/50 p-7 shadow-card transition duration-200 hover:-translate-y-0.5 hover:border-genie-purple hover:shadow-soft"
          >
            <div>
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-genie-purple text-white">
                <Sparkles className="h-6 w-6" aria-hidden="true" />
              </span>
              <h2 className="mt-5 text-2xl font-bold text-genie-dark">Order with Genie</h2>
              <p className="mt-2 text-sm leading-relaxed text-body">
                Streaming AI chat with visible tool-call traces, live cart updates, smart
                clarifying questions, multi-turn edits (&ldquo;make it two&rdquo;), and live SSE
                order tracking.
              </p>
            </div>
            <span className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-genie-purple group-hover:gap-2.5 transition-all">
              Start chatting <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </span>
          </Link>
        </div>
      </section>

      {/* How Genie keeps orders safe */}
      <section className="border-y border-borderline bg-soft-canvas">
        <div className="mx-auto max-w-shell px-4 py-14 sm:px-8">
          <h2 className="text-2xl font-bold text-ink sm:text-[28px]">
            Built for trust, not guesswork
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-body sm:text-base">
            Every safety rule runs inside our commerce API and MCP server — not just in a prompt.
          </p>
          <div className="mt-8 grid gap-5 sm:grid-cols-3">
            {[
              {
                icon: ShieldCheck,
                title: "Fail-closed guardrails",
                text: "Diet lattice (veg, jain, eggetarian, nonveg), allergen tags + Indian-menu keyword scan, and closed-restaurant blocks run at add, preview, and place time.",
              },
              {
                icon: Lock,
                title: "ConfirmationGate in code",
                text: "No order can be placed without a server-issued confirmation ID bound to your user, exact cart hash, and TTL — plus explicit second confirmation above ₹2,000.",
              },
              {
                icon: Zap,
                title: "Remote Streamable HTTP MCP",
                text: "Genie talks to the exact same 8-tool /mcp endpoint available to Claude Desktop, Cursor, and MCP Inspector with per-user bearer tokens.",
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="card-surface p-6">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-twiggy-orange-soft text-twiggy-orange">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 text-base font-bold text-ink">{item.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-body">{item.text}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
