import Link from "next/link";
import { TwiggyLogo } from "./TwiggyLogo";

export function Footer() {
  return (
    <footer className="mt-16 border-t border-borderline bg-ink pb-20 text-white md:pb-0">
      <div className="mx-auto grid max-w-shell gap-10 px-6 py-12 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <TwiggyLogo dark />
          <p className="mt-3 max-w-xs text-sm leading-relaxed text-white/70">
            Your city, made easier. Policy-enforced AI food ordering powered by a remote
            Streamable HTTP MCP server.
          </p>
        </div>

        <div>
          <h3 className="text-sm font-bold uppercase tracking-wider text-white/60">Explore</h3>
          <ul className="mt-3 space-y-2 text-sm text-white/80">
            <li><Link href="/food" className="hover:text-twiggy-orange">Food Discovery</Link></li>
            <li><Link href="/genie" className="hover:text-genie-soft">Genie AI Assistant</Link></li>
            <li><Link href="/orders" className="hover:text-twiggy-orange">Orders & Tracking</Link></li>
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-bold uppercase tracking-wider text-white/60">Safety</h3>
          <ul className="mt-3 space-y-2 text-sm text-white/80">
            <li>Diet & Jain guardrails in code</li>
            <li>Fail-closed allergen checks</li>
            <li>₹2,000 double confirmation</li>
            <li>Prompt-injection neutralization</li>
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-bold uppercase tracking-wider text-white/60">Account</h3>
          <ul className="mt-3 space-y-2 text-sm text-white/80">
            <li><Link href="/auth" className="hover:text-twiggy-orange">Sign in / Sign up</Link></li>
            <li><Link href="/account" className="hover:text-twiggy-orange">Dietary Preferences</Link></li>
            <li className="text-xs text-white/50">India AI Open · Round 2</li>
          </ul>
        </div>
      </div>
      <div className="border-t border-white/10 py-4 text-center text-xs text-white/50">
        © {new Date().getFullYear()} Twiggy Genie. Original brand & design tokens.
      </div>
    </footer>
  );
}
