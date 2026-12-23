# Architecture Decision Records (ADRs)

Each ADR documents the context, decision, rejected alternatives, and trade-offs for walkthrough readiness.

---

## ADR-001: Central Code-Level Policy Engine (`packages/policy`)
- **Req:** M5, M3
- **Context:** Prompts alone cannot guarantee diet, allergen, open-restaurant, budget, or high-value safety—especially when foreign MCP clients bring their own prompts.
- **Decision:** Put every safety rule in pure, side-effect-free TypeScript functions in `packages/policy`, invoked inside the domain layer so REST, `/mcp`, and Genie all inherit the same enforcement.
- **Rejected alternatives:**
  - *Prompt-only guardrails:* Bypassed by prompt injection or foreign MCP clients.
  - *MCP-only guardrails:* REST endpoints and future clients would drift.
- **Trade-off:** Slightly stricter rejection responses; requires structured error codes + hints + safe alternatives so agents can recover cleanly.

## ADR-002: Confirmation ID Scope & Threat Model
- **Req:** M3, M4, M5
- **Context:** `place_order` must never execute blindly or against a mutated/forged/replayed confirmation. However, hidden MCP tests run autonomously with no human clicking a UI button.
- **Decision:** `preview_order` issues a server-generated UUID bound to `(user_id, cart_hash, required_acks, expires_at, consumed_at)`. `place_order` checks:
  1. Existence & ownership (`user_id` match) → else `CONFIRMATION_INVALID`.
  2. **Idempotent replay check BEFORE expiry/hash**: if `consumed_at` is set and `order_id` is linked → return the existing order with `idempotent_replay: true`.
  3. Expiry check → else `CONFIRMATION_EXPIRED`.
  4. `cart_hash` equality (items, price snapshots, fees, totals, diet/allergens/budget/address, `required_acks`) → else `CART_CHANGED`.
  5. `required_acks ⊆ acknowledged` → else `ACKNOWLEDGEMENT_REQUIRED`.
  6. Full policy re-evaluation (TOCTOU protection: open status, availability, diet, allergens, price).
  7. Atomic `UPDATE … SET consumed_at = now() WHERE consumed_at IS NULL RETURNING *` inside the same transaction that creates the order and clears the cart.
- **Honest threat model:** On `/mcp`, `confirmation_id` proves **preview-before-place on the exact cart**—it does *not* prove a human clicked yes. Actual human consent on Genie is enforced by `ConfirmationGate` in `apps/web`; on external MCP clients it relies on client-side HITL approval and server `instructions`.
- **Rejected alternatives:**
  - *Human-only out-of-band confirmation link for MCP:* Would block legitimate automated hidden-test flows.
  - *Checking `cart_hash` before `consumed_at`:* Breaks idempotent replay because the cart is cleared after the first successful order.

## ADR-003: Budget & High-Value Semantics
- **Req:** M2, M5
- **Context:** "Under ₹N" can mean dish price or total payable. The ₹2,000 rule requires asking again.
- **Decision:**
  - Money is stored and computed in **integer paise** with a single shared GST rounding helper (`Math.round(subtotalPaise * 0.05)`).
  - Profile budget and the ₹2,000 `HIGH_VALUE` threshold are evaluated against **total payable** (stricter, never under-counts fees/GST).
  - Both `OVER_BUDGET` and `HIGH_VALUE` accumulate in `required_acks` (never overwrite each other).
  - Search `max_price` filters dish price, and search results also return an `estimated_total_paise` hint once dataset fee assumptions are verified.
- **To confirm on Day 1:** Verify against the 40 sample intents whether budget violations expect soft acknowledgement or hard rejection.

## ADR-004: Allergen Fail-Closed + Word-Boundary Scanning
- **Req:** M5
- **Context:** Allergen tags alone can miss ingredients mentioned in dish names/descriptions, while naive substring matching causes false positives on Indian food (`eggplant`, `butternut`, `nutmeg`, `water chestnut`).
- **Decision:** Combine normalized allergen tags with word-boundary synonym regexes and explicit exclusion lists. Union profile allergens with session/request `avoid_allergens` (additive only—never subtracts from profile). Fail **closed** if allergen data is missing/null for an allergic user, or if a dish says "may contain traces".
- **Rejected alternatives:**
  - *Tags only:* Misses "satay with peanut sauce" style traps.
  - *Substring matching:* Blocks `Baingan Bharta` (eggplant) for egg-allergic users.

## ADR-005: Delivery ETA Formula & Clock Abstraction
- **Req:** M2
- **Context:** ETA must combine dish prep time and distance-based travel, and must be deterministically testable.
- **Decision:**
  - `distance_km = haversine(user, restaurant) * 1.3` (road factor)
  - `travel_min = (distance_km / 25) * 60` (urban average speed)
  - `eta_min = Math.ceil(prep_min + travel_min + 5)` (5-min pickup/handoff buffer)
  - Cart/preview ETA uses the **slowest item's** prep time (dishes cook in parallel).
  - **Default max delivery radius = `20 km`** (raised from `10 km` on Day 2 after auditing all 6 city centroids — max road distances reach `15.90 km` in Chennai and `13.37 km` in Bengaluru, so `10 km` wrongly blocked `R001`/`D0001`).
  - All "open now" and simulator checks take a `Clock` interface operating in `Asia/Kolkata`.

## ADR-006: Stateless Streamable HTTP MCP & Timestamp-Derived Simulator
- **Req:** M2, M3
- **Context:** Serverless/multi-request reliability with no sticky sessions or background cron workers.
- **Decision:** Run `@modelcontextprotocol/sdk` `StreamableHTTPServerTransport` in stateless mode with per-request bearer auth bound to the user. Derive order status purely from `placed_at`, `now`, and phase durations (`SIM_SPEED` configurable) and lazily persist `order_events`.
- **Trade-off:** No server-initiated unsolicited MCP notifications on stateless GET; live tracking uses a dedicated SSE endpoint (`/api/orders/:id/stream`) on the REST API.

## ADR-007: Cross-User Isolation Returns 404 (Not 403)
- **Req:** M1
- **Context:** Returning 403 confirms that another user's resource ID exists.
- **Decision:** Every repository query requires `userId` as a mandatory parameter. Missing and cross-user records both return `404`.
- **Rejected alternatives:** *403 Forbidden:* Enables resource ID enumeration.

## ADR-008: Prompt-Injection Defense (Neutral Placeholder + All Surfaces)
- **Req:** M5
- **Context:** Restaurant descriptions (and potentially dish text, `cart_items.notes`, or preference memory) can carry prompt injections.
- **Decision:** Normalize Unicode (strip zero-width chars, HTML comments, control chars), detect injection patterns, store raw text separately for audit only, and **replace flagged free text with a neutral placeholder** rather than partially stripping it. Enforce explicit column allowlists in DB queries so `description_raw` is never returned.

## ADR-009: Ask vs Act Rule (Genie Agent)
- **Req:** M4
- **Context:** Walkthrough asks how the agent decides whether to ask a clarifying question or take action.
- **Decision:** Act immediately on **reversible** steps fillable from profile/context (search, add/edit cart). Call `ask_clarification` (hard-capped at **1 per turn** in code) only when a missing slot materially changes the outcome and cannot be defaulted. Never ask for data already in the profile (city, diet, allergens, budget).
- **Rejected alternatives:** *Always asking before searching:* Slow, robotic UX. *Never asking:* Orders wrong items on ambiguous requests.

## ADR-010: Independent Eval Verifier
- **Req:** M6
- **Context:** Grading our own policy engine would mask shared bugs.
- **Decision:** Keep `evals/` verifier logic standalone, checking final cart/orders directly against raw `data/*.json` without importing `packages/policy` or `packages/shared` business rules. Hold out synthetic adversarial tasks from prompt tuning.

## ADR-011: 100% Free ($0, No Credit Card) Hosting & LLM Stack
- **Req:** Eng, M6
- **Context:** Project constraint requires zero paid services ("not a single penny").
- **Decision:**
  - **Source & CI:** GitHub Public repo + GitHub Actions (unlimited free minutes for public repos) + `gitleaks-action`.
  - **Postgres DB:** **Neon** free tier (Singapore `ap-southeast-1`, no credit card).
  - **API Host:** **Render** Web Service free tier (Singapore, no credit card) paired with a free **cron-job.org / UptimeRobot** keep-alive ping on `/healthz` every 5–10 minutes during demos/evaluation to mitigate 15-minute idle sleep.
  - **Web Host:** **Vercel** Hobby free tier (`sin1` region, Deployment Protection disabled before submission).
  - **LLM Providers:** **Google AI Studio** (`GEMINI_API_KEY`, `gemini-2.5-flash` free tier) primary + **Groq** (`GROQ_API_KEY`, free tier) fallback for rate-limit resilience during evals.
- **Rejected alternatives:**
  - *Fly.io / Railway:* Require a credit card or transition off trial into paid plans.
  - *Separate Redis for rate limiting:* Adds paid/extra infra; in-memory fixed-window limiter is sufficient for a single free-tier container (honestly documented limitation).
- **Trade-off:** Render free tier sleeps if unpinged for >15 min; external keep-alive ping keeps it warm at $0 cost during grading windows.
