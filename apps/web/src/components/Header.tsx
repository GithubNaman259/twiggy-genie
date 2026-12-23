"use client";

import {
  Home,
  MapPin,
  Receipt,
  ShoppingBag,
  Sparkles,
  User,
  UtensilsCrossed,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "./SessionProvider";
import { TwiggyLogo } from "./TwiggyLogo";

export function Header() {
  const pathname = usePathname();
  const { authenticated, profile, cartCount } = useSession();

  const navLink = (href: string, label: string) => {
    const active = pathname === href || (href !== "/" && pathname.startsWith(href));
    return (
      <Link
        href={href}
        className={`text-sm font-semibold transition duration-150 ${
          active ? "text-twiggy-orange" : "text-ink hover:text-twiggy-orange"
        }`}
      >
        {label}
      </Link>
    );
  };

  return (
    <>
      <header className="sticky top-0 z-40 h-[74px] border-b border-borderline bg-canvas/95 backdrop-blur">
        <div className="mx-auto flex h-full max-w-shell items-center justify-between px-4 sm:px-8">
          <div className="flex items-center gap-5">
            <Link href="/" className="shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-twiggy-orange rounded-lg">
              <TwiggyLogo />
            </Link>
            <Link
              href={authenticated ? "/account" : "/auth"}
              className="hidden items-center gap-1.5 rounded-full border border-borderline bg-soft-canvas px-3 py-1.5 text-xs font-medium text-ink transition hover:border-twiggy-orange/40 sm:inline-flex"
            >
              <MapPin className="h-3.5 w-3.5 text-twiggy-orange" aria-hidden="true" />
              <span>{profile?.city ?? "Bengaluru"}</span>
              {profile?.diet && (
                <span className="ml-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold capitalize text-success">
                  {profile.diet}
                </span>
              )}
            </Link>
          </div>

          <nav className="hidden items-center gap-6 md:flex" aria-label="Primary">
            {navLink("/food", "Food")}
            <Link
              href="/genie"
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold transition duration-150 ${
                pathname.startsWith("/genie")
                  ? "bg-genie-purple text-white shadow-soft"
                  : "bg-genie-soft text-genie-dark hover:bg-genie-purple hover:text-white"
              }`}
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>Genie</span>
              <span className="rounded-full bg-white/25 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide">
                AI
              </span>
            </Link>
            {navLink("/orders", "Orders")}
            {navLink(authenticated ? "/account" : "/auth", authenticated ? "Account" : "Sign in")}
            <Link
              href="/genie"
              className="relative inline-flex items-center gap-1.5 rounded-btn border border-borderline bg-canvas px-3 py-2 text-sm font-semibold text-ink transition hover:bg-soft-canvas"
              aria-label={`Cart with ${cartCount} items`}
            >
              <ShoppingBag className="h-4 w-4 text-twiggy-orange" aria-hidden="true" />
              <span>Cart</span>
              {cartCount > 0 && (
                <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-twiggy-orange px-1.5 text-[11px] font-bold text-white">
                  {cartCount}
                </span>
              )}
            </Link>
          </nav>

          {/* Compact mobile right actions */}
          <div className="flex items-center gap-2 md:hidden">
            <Link
              href="/genie"
              className="relative inline-flex h-11 w-11 items-center justify-center rounded-btn border border-borderline bg-canvas text-ink"
              aria-label={`Cart with ${cartCount} items`}
            >
              <ShoppingBag className="h-5 w-5 text-twiggy-orange" aria-hidden="true" />
              {cartCount > 0 && (
                <span className="absolute right-1.5 top-1.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-twiggy-orange px-1 text-[10px] font-bold text-white">
                  {cartCount}
                </span>
              )}
            </Link>
          </div>
        </div>
      </header>

      {/* Mobile sticky bottom nav keeping Genie 1 tap away (>=44px tap targets) */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-40 grid grid-cols-5 border-t border-borderline bg-canvas/95 backdrop-blur md:hidden"
        aria-label="Mobile navigation"
      >
        {[
          { href: "/", label: "Home", icon: Home },
          { href: "/food", label: "Food", icon: UtensilsCrossed },
          { href: "/genie", label: "Genie", icon: Sparkles, genie: true },
          { href: "/orders", label: "Orders", icon: Receipt },
          { href: authenticated ? "/account" : "/auth", label: "Account", icon: User },
        ].map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
                item.genie
                  ? active
                    ? "text-genie-purple"
                    : "text-genie-dark"
                  : active
                    ? "text-twiggy-orange"
                    : "text-body"
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
