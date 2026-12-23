# Day 2 Context Snapshot — Twiggy Genie

- **Date:** 2026-12-22
- **Tag:** `day-2` (commit `c0d70e2`)
- **Remote status:** `day-1` (`977626e`) is pushed to `origin/main`; Day 2 commits (`4db9eb1..c0d70e2`) are local on `main` (ready to push via GitHub Desktop).
- **Previous snapshot:** [DAY_1.md](DAY_1.md)
- **Purpose:** Complete cumulative handoff so any local engineer or AI agent can jump straight into **Day 3 (MCP server)** or live Neon/Render deployment with zero missing context.

---

## 1. Quick Start (Orient in 2 Minutes)

```powershell
# From repo root: a:\Ai India Open
npm run build        # shared -> policy -> api (strict TS, ESM NodeNext)
npm run typecheck    # includes *.test.ts across all workspaces
npm test             # 22/22 tests (shared:6, policy:6, api:5, orders:4, property:1 / 120k cells)
npm run audit:dataset # verifies data/, 8/8 injections, 0 allergen FP, max city distances
```

**Important PowerShell 5.1 notes:**
- Do **not** use `&&` / `||` in Windows PowerShell 5.1 (use `;` and check `$LASTEXITCODE`).
- Avoid complex inline `node -e` with nested quotes — put reusable scripts under `scripts/`.

---

## 2. What Is Built So Far (Cumulative Through Day 2)

| Package | Status | Responsibility |
|---|---|---|
| `@twiggy/shared` | Done | `DIET_VALUES` (4 diets + aliases), `CITY_ALIASES`, `ORDER_STATUSES`, `ERROR_CODES`, integer-paise money + single GST rounding (`Math.round(subtotal * 0.05)`), `HIGH_VALUE_THRESHOLD_PAISE` (`200000`), IST `Clock` + overnight opening-hours check, Haversine ETA (`roadFactor=1.3`, `avgSpeed=25`, `pickup=5`, **`defaultMaxRadiusKm=20`**), `DomainError`, SHA-256 `computeCartHash` |
| `@twiggy/policy` | Done | Pure guardrail engine: `isDishAllowedForDiet` (lattice + fail-closed null), `checkDishAllergens` (canonical tags + word-boundary synonyms + Indian-menu exclusions + fail-closed null + `allergensMaybe`), `sanitizeCatalogText` (`"[Description unavailable]"` placeholder on flagged text), `sanitizeUserNote`, `evaluateDish`, `evaluateCart` (accumulates **both** `OVER_BUDGET` and `HIGH_VALUE`) |
| `@twiggy/api` | Done (M1/M2/M5/G3 REST) | Express API, root `.env` loader (`src/env.ts`), secret-redacting JSON logger (`src/logger.ts`), Drizzle schema (`src/db/schema.ts`), idempotent SQL migration (`0001_init.sql`), idempotent seed (`src/seed/seed.ts`), `scrypt` + SHA-256 bearer auth, `InMemoryRepository` + `PgRepository` (atomic confirmation tx), cart/order domain services, timestamp-derived simulator (`src/sim/simulator.ts`), REST + SSE endpoints |
| `/mcp` server | **Next (Day 3)** | Not started yet — must expose **exact 8 tools** over stateless Streamable HTTP |
| `apps/web` (Genie) | Planned (Day 4) | Next.js BFF + streaming chat + `ask_clarification` + `ConfirmationGate` + trace + cart + preview + SSE card |
| `evals/` | Planned (Day 4–5) | Runner + user simulator + standalone verifier reading raw `data/*.json` |

---

## 3. REST API Surface (All Live in `apps/api/src/http/server.ts`)

| Method & Path | Auth | Notes |
|---|---|---|
| `GET /healthz` | Public | Keep-alive probe for Render free tier |
| `POST /api/eval/token` | Public (120/min/IP) | **Required contract.** Body: `{diet, allergens?, city, budget?}` → `{token}` (`tw_...`). Accepts diet/city aliases; 400 lists valid values. |
| `POST /api/auth/signup` | Public | Email + password (`scryptSync`), creates user + profile + session token (`201`) |
| `POST /api/auth/login` | Public | Returns session bearer token (`200`) |
| `POST /api/auth/logout` | Bearer | Revokes current token |
| `GET /api/profile` / `PUT /api/profile` | Bearer | Scoped strictly to `req.auth.userId` |
| `GET /api/restaurants` | Bearer | Dish-level filters (`query`, `cuisine`, `veg_only`, `max_price`, `min_rating`, `max_eta_minutes`, `spice_min`, `spice_max`, `open_now`, `avoid_allergens`, `limit` 1..25, `cursor`). Implicitly enforces profile diet + allergens. Returns `estimatedTotalPaise` hint. |
| `GET /api/restaurants/:id/menu` | Bearer | Keeps `R001`–`R120` IDs; `hide_unsafe=true` default returns `hiddenUnsafeCount` + `safeForYou`. Never returns raw flagged descriptions. |
| `GET /api/cart` | Bearer | Returns items, live vs snapshot prices, fee breakdown, ETA, warnings, `requiredAcks`, `sessionAvoidAllergens` |
| `POST /api/cart/items` | Bearer | Body: `{dish_id, mode: "add"\|"set"\|"remove", quantity?, notes?, avoid_allergens?, replace_cart?}`. Enforces policy *before* radius, single-restaurant rule (`409 CART_RESTAURANT_MISMATCH`), sanitizes `notes`, persists `sessionAvoidAllergens` additively, returns `safeAlternatives` on block. |
| `DELETE /api/cart` | Bearer | Empties active cart |
| `POST /api/orders/preview` | Bearer | Re-runs policy, surfaces `priceChangedItems`, computes complete `cart_hash`, persists `order_previews` with TTL (`confirmationTtlSeconds=300`), returns `confirmationId`, breakdown, `warnings`, `requiredAcknowledgements`, `expiresAt`. |
| `POST /api/orders` | Bearer | Body: `{confirmation_id, acknowledged?, avoid_allergens?}`. Executes 6-check ADR-002 flow; returns `201` on new order or `200` with `idempotentReplay: true` on replay. |
| `GET /api/orders` | Bearer | User-scoped order list with derived statuses |
| `GET /api/orders/:id` | Bearer | Derived status + timeline + ETA remaining; lazily persists `order_events`; **404** for cross-user |
| `POST /api/orders/:id/cancel` | Bearer | Allowed in `PLACED`/`ACCEPTED` only; already-cancelled is idempotent; `CANNOT_CANCEL` in later states; **404** for cross-user |
| `GET /api/orders/:id/stream` | Bearer | G3 SSE stream pushing `order_status` snapshots every 2s until `DELIVERED`/`CANCELLED` or disconnect; **404** for cross-user |

---

## 4. Non-Negotiable Invariants Already Implemented

1. **Exact confirmation flow (`ADR-002`, `apps/api/src/domain/orders.ts`):**
   1. Existence & ownership (`userId`) → else `CONFIRMATION_INVALID`
   2. **Idempotent replay BEFORE expiry & `cart_hash`**: if `consumedAt && orderId`, return original order with `idempotentReplay: true` (works even though cart is now cleared and even after TTL expires!)
   3. Expiry check → else `CONFIRMATION_EXPIRED`
   4. Complete `cart_hash` equality (`restaurantId`, sorted items + live prices + notes, full fee breakdown + total, profile diet/allergens/budget/lat/lng, `requiredAcks`, `sessionAvoidAllergens`) → else `CART_CHANGED`
   5. `requiredAcks ⊆ acknowledged` (`OVER_BUDGET`, `HIGH_VALUE` both accumulate!) → else `ACKNOWLEDGEMENT_REQUIRED`
   6. Full policy re-run (TOCTOU: open status, availability, diet, allergens)
   7. Atomic single-use claim (`UPDATE … SET consumed_at = now() WHERE consumed_at IS NULL`) + order insert + order items + `order_events(PLACED)` + cart delete in **one DB transaction** (`PgRepository.placeOrderAtomic`)
2. **Honest threat model:** On `/mcp`, `confirmation_id` proves *preview-before-place on the exact cart* (not human consent, since automated hidden tests call it directly). Human consent on Genie lives in `ConfirmationGate` (`apps/web`, Day 4).
3. **Raw injection isolation (`ADR-008`):** `description_raw` lives strictly in `restaurant_audit`; the serving `restaurants` table only holds `description_safe` (neutral placeholder `"[Description unavailable]"` for all 8 flagged restaurants).
4. **Cross-user isolation (`ADR-007`):** Always `404`, never `403`, on track, cancel, and SSE stream.
5. **Auth header hygiene:** Missing/invalid token returns `401` with `WWW-Authenticate: Bearer realm="twiggy-genie"` — **no** `resource_metadata` until an OAuth metadata endpoint actually exists.
6. **Secret redaction:** `apps/api/src/logger.ts` recursively redacts `authorization`, `password`, `token`, `cookie`, `api_key`, `secret`.

---

## 5. Bugs Caught & Fixed on Day 2 (Read Before Changing Code!)

1. **CRITICAL — `MAX_DELIVERY_RADIUS_KM=10` blocked `R001` / `D0001`:** Max road distances from city centroids are `Bengaluru 13.37`, `Mumbai 15.61`, `Delhi 11.57`, `Hyderabad 14.75`, `Pune 11.53`, `Chennai 15.90 km`. Raised default to **`20 km`** in `packages/shared/src/eta.ts`, `apps/api/src/config.ts`, `.env.example`, and `.env`.
2. **Error priority masked `RESTAURANT_CLOSED`:** Delivery radius ran before `evaluateDish`. Reordered `cart.ts` so policy errors run first.
3. **Workspace `.env` lookup bug:** `import "dotenv/config"` reads `cwd/.env` (`apps/api/.env`), missing repo-root `.env`. Added `apps/api/src/env.ts` checking `cwd` and repo root.
4. **Dead `priceChanged` warning mislabeled `OVER_BUDGET`:** Removed dead block in `cart.ts`; `preview_order` surfaces `priceChangedItems` explicitly.
5. **Test fixture bug:** `orders.test.ts` initially picked a Desserts restaurant with no allergen-free veg dish as its second restaurant; fixed fixture selection.
6. **`property.test.ts` speed:** Replaced 600k inline Vitest `expect()` calls with an error collector array (`36s` → `23s`).

---

## 6. Test Matrix (All Green — 22/22)

- `packages/shared/src/shared.test.ts` — **6 passed** (diets, cities, paise/GST rounding, IST overnight hours, ETA/radius, `cart_hash` sensitivity)
- `packages/policy/src/policy.test.ts` — **6 passed** (diet lattice + fail-closed null, Indian-menu false-positive exclusions, synonyms + missing-data fail-closed, all 3 dataset injection templates + note injection, closed + accumulated `OVER_BUDGET`/`HIGH_VALUE`, session `avoid_allergens`)
- `apps/api/src/api.test.ts` — **5 passed** (`/healthz`, `POST /api/eval/token` 4 diets + aliases + 400s, clean 401 without `resource_metadata`, signup/profile/logout revocation, search + `R007` injection withheld + `R001` `hide_unsafe`)
- `apps/api/src/orders.test.ts` — **4 passed** (single-restaurant mismatch + `replace_cart`, `add|set|remove` + hint, note sanitization, cross-turn `session_avoid_allergens`, closed TOCTOU at `add`/`preview`/`place`, price drift, forged/expired/wrong-user/cart-changed, acks, **post-clear & post-expiry idempotent replay**, cross-user **404 isolation** on track/cancel/SSE, fake-clock simulator lifecycle, cancel rules)
- `apps/api/src/property.test.ts` — **1 passed** (exhaustive **120,000** cells: 3,000 real dishes × 4 diets × 10 allergen sets — **0 violations**)

---

## 7. Day 2 Commits

| SHA | Message |
|---|---|
| `4db9eb1` | `fix(api): load root .env across workspaces and raise radius to 20km` |
| `f7dd4fa` | `feat(orders): add cart, 6-check confirmation, simulator and SSE` |
| `45cf61a` | `test(api): add 120k-cell policy matrix and adversarial order tests` |
| `c0d70e2` | `docs: record Day 2 build log, distance audit and traceability` *(tag: `day-2`)* |

---

## 8. External State & Pending Blockers

- **GitHub push status:** Commit `14a856c` (and all Day 1–2 commits) **pushed to `origin/main`** by user on 2026-12-22.
- **Neon Postgres 18** project `twiggy-genie` (Singapore `ap-southeast-1`, Free plan) is **migrated, seeded, and smoke-tested live** (`120` restaurants, `3,000` dishes, `8` flagged descriptions neutralized; `scripts/smoke-test-live.mjs` passed 100% against `PgRepository`!).
- **Render API (Free tier, Singapore):** **LIVE** at `https://twiggy-genie-api-e627.onrender.com` — `scripts/smoke-test-live.mjs` passed 100% against the live public URL!
  - *Optional not done yet:* Free `cron-job.org` / UptimeRobot 10-min keep-alive ping on `/healthz` has **not** been configured yet (Render free tier may sleep after 15 min idle until configured).
- **Day 1 & Day 2 status:** **100% COMPLETE** (repo, CI, dataset audit, `@twiggy/shared`, `@twiggy/policy`, 120k-cell property test, full REST + SSE API, Neon Postgres live, Render API live, `docs/API_REFERENCE.md`, `DAY_1.md`, `DAY_2.md`).
- **Remaining for Days 3–5:** MCP server at `/mcp` (Day 3), Genie web app + Vercel deploy + eval harness (Day 4), full 40×3 evals + polish + bonus + final docs (Day 5). LLM keys (`GEMINI_API_KEY` / `GROQ_API_KEY`) needed on Day 3–4.
- **Reminder:** Verify `apps/api` `is_open` vs `open_hours` behavior if automated hidden tests run during `02:00–10:00 IST` (all 120 restaurants have `open_hours` inside `10:00-02:00`).

---

## 9. Exact Next Steps — Day 3 (MCP Server at `/mcp`)

1. Install `@modelcontextprotocol/sdk` (check SDK version compatibility with Express + stateless `StreamableHTTPServerTransport` + `outputSchema`).
2. Implement `apps/api/src/mcp/` mounted at `POST /mcp` (stateless mode, per-request server bound to `req.auth`, shared bearer auth middleware, conditional `Origin`, `Accept` handling, rate limit).
3. Register **exact 8 tools** (contract test asserts exact count & names):
   - `search_restaurants`, `get_menu`, `add_to_cart` (`mode: add|set|remove`), `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
4. Return `isError: true` with `{code, message, hint, retryable}` JSON in `content` (do **not** emit `outputSchema`-validated `structuredContent` on errors).
5. Write strong server `instructions` and tool descriptions as prompts for foreign agents (never mention local `ask_clarification` in `/mcp`).
6. Write MCP SDK client contract suite + 15 hidden-test rehearsal scenarios (allergen traps, budget traps, injections, forged/expired/reused confirmation, `R001`/`D0001`).
7. Verify in MCP Inspector / Cursor / Claude Desktop (`mcp-remote`), capture screenshots, create `docs/daily/DAY_3.md`, update `docs/BUILD_LOG.md`, and tag `day-3`.
