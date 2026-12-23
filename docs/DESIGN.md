# Twiggy — Website Design & Product Specification

> **Adaptation note for India AI Open Round 2 (read first):**
> - This document is the **visual & UX source of truth** for `apps/web` (Twiggy Orange `#F47721`, Genie Purple `#6941C6`, `#F3EEFF` / `#3E287A` Genie surfaces, Deep Ink `#252536`, `Plus Jakarta Sans`, 14–18px rounded cards, header/footer layout, accessibility, motion, responsive breakpoints).
> - **Architecture & scope stay aligned with the graded brief (`PLAN.md`):**
>   - Frontend framework is **Next.js App Router** (on Vercel Hobby `$0`), not Vite, so the BFF (`/api/chat`) keeps the user's `tw_...` bearer token inside an `httpOnly; SameSite=Lax` cookie and streams AI SDK tool calls from our live `/mcp` endpoint.
>   - **Real data only:** `/` (Twiggy landing showcasing Genie), `/food` (real 120 restaurants & 3,000 dishes with diet/allergen safety filtering), **`/genie`** (signature streaming AI ordering agent on `/mcp` with visible tool-call trace, live cart panel, preview card with explicit Confirm & `HIGH_VALUE` second confirmation, and inline SSE tracker), `/orders`, `/track/[orderId]`, `/account`, and `/auth` — no fake parcel-errand or mock grocery backend.

---

## Brand Positioning & Visual Tokens

- **Positioning:** *Twiggy — Your city, made easier.* ("Food, curated menus, and AI-assisted ordering — handled safely.")
- **Logo:** Original compact SVG Twiggy wordmark (rounded geometric sans + spark/leaf motif; not copying Swiggy).

### Colour Tokens

| Token | Hex | Usage |
|---|---|---|
| Twiggy Orange | `#F47721` | Primary brand accent, key CTAs |
| Genie Purple | `#6941C6` | Genie identity, AI agent accents, nav highlight |
| Genie Soft | `#F3EEFF` | Soft Genie backgrounds, prompt chips, AI cards |
| Genie Dark | `#3E287A` | Headings/text on Genie soft surfaces |
| Deep Ink | `#252536` | Main text and headings (never pure black) |
| Body Grey | `#666875` | Supporting text |
| Muted Grey | `#9294A0` | Metadata and placeholders |
| Canvas | `#FFFFFF` | Main background |
| Soft Canvas | `#F7F7F9` | Alternate sections |
| Border | `#E8E8ED` | Dividers and input borders |
| Success | `#218653` | Confirmed, open, safe-diet states |
| Warning | `#D97706` | Budget / high-value cautions and pending states |
| Error | `#D64545` | Errors, closed restaurants, blocked allergens |

### Typography & Shape

- **Primary font:** `Plus Jakarta Sans` (weights 400, 500, 600, 700, 800 via `next/font/google`).
- **Scale:** Hero `42–48px` (mobile `30–34px`), Page `30–36px` (`25–29px`), Section `24–28px` (`21–24px`), Card title `16–18px` (`15–17px`), Body `15–16px` (`14–15px`), Metadata `12–13px`, Button `14–15px`.
- **Radii:** Cards `14–18px`, search/inputs `10–14px`, buttons `10–12px`, pills only for compact chips/badges.
- **Inputs:** `48–54px` height desktop, `48–52px` mobile.
- **Header:** White bar, `72–80px` height, `max-w-[1280px]` container, logo + city selector left, Food / **Genie** (purple accent) / Orders / Account / Cart badge right. Mobile bottom nav keeps **Genie** one tap away (`>=44px` tap targets).
- **Motion:** `150–220ms` hover/focus, `200–300ms` cards/modals, respect `prefers-reduced-motion`.
- **Accessibility:** Semantic landmarks, explicit labels, never rely on color alone for status, visible focus rings, keyboard-navigable controls, `aria-live` for streaming & status updates.

## Routes Implemented in `apps/web` (Day 4)

| Route | Purpose |
|---|---|
| `/` | Twiggy home: hero + universal food/Genie search + prominent **Genie** feature panel + popular restaurants from live API |
| `/food` | Real 120-restaurant discovery grid with filters (cuisine, veg, spice, max price, ETA, open status) + safe menu modal/drawer |
| `/genie` | **Signature AI ordering workspace**: streaming chat on `/mcp`, quick prompt chips, collapsible readable tool-call trace (**G1**), live cart panel, preview card with Confirm & ₹2,000 high-value confirmation, inline SSE tracker (**G3**) |
| `/orders` | Current & past orders with live derived status badges |
| `/track/[orderId]` | Vertical order tracking timeline powered by SSE (`/api/orders/:id/stream`) + cancel button when `PLACED`/`ACCEPTED` |
| `/account` | Profile editor (diet: 4 values, allergens, budget in ₹, city, address) |
| `/auth` | Sign up / Sign in (httpOnly BFF cookie session) |

## Responsive Breakpoints

- `< 480px`: Single column, compact header, 2-column chips, sticky mobile bottom nav.
- `480–767px`: Larger mobile cards, clean stacked Genie workspace (Chat / Cart tabs).
- `768–1023px`: Tablet 2-column grids.
- `1024–1279px`: Compact desktop 3-column restaurant grid; split Genie chat + cart panel.
- `>= 1280px`: Full `1280px` container, 3–4 column food cards, generous Genie chat + sticky cart rail.
