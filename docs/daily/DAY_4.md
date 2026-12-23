# Day 4 Context Snapshot — Twiggy Genie

- **Date:** 2026-12-23 *(honest real-time commit date)*
- **Tag:** `day-4`
- **Previous snapshots:** [DAY_1.md](DAY_1.md) · [DAY_2.md](DAY_2.md) · [DAY_3.md](DAY_3.md)
- **Live API + `/mcp`:** `https://twiggy-genie-api-e627.onrender.com` (Render Free, Singapore + Neon Postgres 18 Free, Singapore)
- **Purpose:** Self-contained handoff so any local engineer or AI agent can deploy `apps/web` to Vercel Hobby (`$0`), run end-to-end evals, and finish **Day 5**.

---

## 1. What Was Built on Day 4 (`M4`, `G1`, `G3`, `M6` skeleton)

### Design System (`docs/DESIGN.md`)
Adopted the user's exact brand/visual tokens on Next.js 15 App Router + Tailwind CSS:
- **Twiggy Orange:** `#F47721` (primary brand CTA)
- **Genie Purple:** `#6941C6` (`#F3EEFF` soft / `#3E287A` dark — signature Genie identity)
- **Neutrals & Semantic:** Deep Ink `#252536`, Body `#666875`, Muted `#9294A0`, Canvas `#FFFFFF`, Soft `#F7F7F9`, Border `#E8E8ED`, Success `#218653`, Warning `#D97706`, Error `#D64545`
- **Font:** `Plus Jakarta Sans` (`next/font/google`), original Twiggy SVG spark/leaf wordmark, 74px white header, mobile bottom nav (`>=44px` tap targets), `prefers-reduced-motion` + `aria-live` accessibility.

### `apps/web` Architecture
- **BFF & Auth (`src/lib/auth.ts`, `src/app/api/**`):** Stores the user's `tw_...` bearer token exclusively inside an **`httpOnly; SameSite=Lax`** cookie; browser JS never sees tokens. Includes `SameSite` + Origin checks, `/api/auth/demo` (1-click incognito demo via `/api/eval/token`), SSE tracking proxy (`/api/orders/[id]/stream`), and `POST /api/chat` (`maxDuration = 60`).
- **Genie Agent Core (`src/agent/`):**
  - `allergens.ts`: deterministic extractor (English + Hinglish `"bina peanut"`) accumulated additively across the conversation so stated allergens survive cart clears and LLM omissions.
  - `confirmationGate.ts`: **code-level human-consent gate** rejecting blind `place_order`, same-turn previews, mismatched IDs, and negated/edited/question replies (`"yes, wait, remove the raita"`, `"ok but swap..."`, `"nahi cancel"`, `"yes?"`), allowing clean English + Hinglish affirmative combos (`"haan kar do"`), and enforcing a **second explicit confirmation** for `HIGH_VALUE` (`> ₹2,000`).
  - `llm.ts`: swappable OpenAI-compatible tool-calling adapter (`GEMINI_API_KEY` primary `gemini-2.5-flash` + `GROQ_API_KEY` fallback `llama-3.3-70b-versatile` on 429/5xx, retry with backoff, returns token counts).
  - `trace.ts`: readable one-line summaries + expandable raw JSON for every tool call (**G1**).
  - `runTurn.ts`: connects directly to our live remote **`/mcp`** endpoint via `@modelcontextprotocol/sdk`, adds local `ask_clarification` (hard-capped at **1 call/turn**), injects accumulated `avoid_allergens`, runs `ConfirmationGate`, wraps catalog results as `UNTRUSTED_CATALOG_DATA`, and streams NDJSON events.
- **Pages:** `/` (hero + ask Genie + purple Genie feature card + trust pillars), `/food` (120 restaurants + filters + safe menu drawer showing `hiddenUnsafeCount`), `/genie` (signature streaming workspace, collapsible **G1** trace, `ask_clarification` pills, live cart panel, preview card with Confirm & High-Value buttons, inline **G3** SSE tracking card), `/orders`, `/track/[orderId]`, `/account`, `/auth` (with 1-click demo).
- **Vercel config:** `apps/web/vercel.json` pinned to Singapore (`sin1`) to co-locate with Render + Neon.

### Standalone Eval Harness (`evals/`)
- `evals/verifier.mjs`: **100% standalone** (zero imports from `packages/policy` or `packages/shared`, reads raw `data/*.json` directly — ADR-010).
- `evals/verifier.test.mjs`: deterministic Node test proving the verifier catches allergen tag, `Fish Fry` keyword, diet, budget, injection leak, and clarification checks.
- `evals/pricing.mjs` + `evals/runner.mjs`: reproducible runner over `data/intents.json` (minting isolated users via `/api/auth/demo`, calling `/api/chat`, writing `evals/results/latest.json`).

---

## 2. Bugs Caught & Fixed on Day 4

1. **Hinglish combo-affirmative rejected:** `"haan kar do"` initially failed `AFFIRMATIVE_RE` in `confirmationGate.ts`. Expanded regex to accept natural affirmative combos while still rejecting every negation/edit/question word.
2. **Offline sandbox blocked `next/font/google` & `npm install`:** Installed `apps/web` deps and ran `next build` with network access enabled (`Plus Jakarta Sans` fetched cleanly).

---

## 3. Verification

- `npm run typecheck -w @twiggy/web`: **exit 0**
- `npm run test -w @twiggy/web` (`agent.test.ts`): **4/4 passing**
- `node --test evals/verifier.test.mjs`: **2/2 passing**
- `npm run build -w @twiggy/web`: **exit 0** (20/20 pages + 15 BFF routes, `/genie` 114 kB First Load JS)
- Full monorepo tests: **31/31 passing** (`shared`: 6, `policy`: 6, `api`: 5, `orders`: 4, `property`: 1, `mcp`: 3, `web`: 4, `verifier`: 2)

---

## 4. External Setup Pending & Day 5 Next Steps

1. **Add free LLM key** (`GEMINI_API_KEY` from `https://aistudio.google.com/apikey`, optional `GROQ_API_KEY` backup) to local `.env` and Vercel env vars.
2. **Deploy `apps/web` on Vercel Hobby (`$0`):** Root Directory `apps/web`, set `API_INTERNAL_BASE_URL` / `NEXT_PUBLIC_API_BASE_URL` = `https://twiggy-genie-api-e627.onrender.com`, `MCP_SERVER_URL` = `https://twiggy-genie-api-e627.onrender.com/mcp`, `GEMINI_API_KEY`, **disable Deployment Protection**, add Vercel URL to Render `ALLOWED_ORIGINS`, verify in **incognito**.
3. **Day 5:** Run `node evals/runner.mjs --limit 40 --repeats 3`, triage failures into `docs/EVAL_LOG.md` (real failure → fix → before/after delta), inject README eval table, optional **G2** preference memory & time-of-day suggestions, final secrets scan, live smoke test, `docs/daily/DAY_5.md`, tag `day-5`.
