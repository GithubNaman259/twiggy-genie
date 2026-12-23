# Day 3 Context Snapshot — Twiggy Genie

- **Date:** 2026-12-23
- **Tag:** `day-3`
- **Previous snapshots:** [DAY_1.md](DAY_1.md) · [DAY_2.md](DAY_2.md)
- **Live API (Day 1–2 already deployed):** `https://twiggy-genie-api-e627.onrender.com` (Render Free, Singapore + Neon Postgres 18 Free, Singapore)
- **Remote push status:** `14a856c` was pushed by user on 2026-12-22. Day 3 commits are local on `main` (ready for GitHub Desktop → `Push origin`, which also triggers Render auto-deploy of `/mcp`).
- **Optional keep-alive status:** `cron-job.org` 10-min ping on `/healthz` is **still not configured** (Render free tier may sleep after 15 min idle).
- **Purpose:** Complete handoff so any local engineer or AI agent can immediately test `/mcp` live and start **Day 4 (Genie web agent, Next.js BFF, `ConfirmationGate`, eval harness, Vercel deploy)**.

---

## 1. Quick Start (Orient in 2 Minutes)

```powershell
# From repo root: a:\Ai India Open
npm run build         # shared -> policy -> api
npm run typecheck     # strict TS across all workspaces (incl. *.test.ts)
npm test              # 25/25 tests (shared:6, policy:6, api:5, orders:4, property:1, mcp:3)
node scripts/smoke-test-mcp.mjs https://twiggy-genie-api-e627.onrender.com   # after Render deploys Day 3
```

---

## 2. What Was Built on Day 3 (`M3`)

| File | Purpose |
|---|---|
| `apps/api/src/mcp/instructions.ts` | Server `instructions` sent on MCP `initialize` — ordering workflow, paise vs ₹ units, `add_to_cart` modes, `avoid_allergens`, injection hygiene, `OVER_BUDGET` / `HIGH_VALUE` second confirmation. Never mentions Genie-local `ask_clarification`. |
| `apps/api/src/mcp/server.ts` | `createTwiggyMcpServer(auth, services)` using `@modelcontextprotocol/sdk@1.32.3` `registerTool`. Exposes **exact 8 tools** with typed zod `inputSchema` & `outputSchema`, `structuredContent`, readable formatted `₹` text fallbacks, and annotations. On `isError: true`, returns JSON `{error}` text **without** `structuredContent` so strict clients never fail schema validation. |
| `apps/api/src/mcp/httpHandler.ts` | Stateless `StreamableHTTPServerTransport` handler (`POST /mcp`, fresh server + transport per request bound to `req.auth`, cleanup on `res.on("close")`, clean `405` on `GET`/`DELETE`). |
| `apps/api/src/http/server.ts` | Mounted `/mcp` behind shared `apiLimiter` + `requireAuth` (same bearer token middleware as `/api/*`). Added `mcp-session-id` to CORS `exposedHeaders`. |
| `apps/api/src/mcp.test.ts` | Real SDK `Client` + `StreamableHTTPClientTransport` contract suite + **15-scenario hidden-test rehearsal** against the real 120-restaurant, 3,000-dish dataset. |
| `scripts/smoke-test-mcp.mjs` | Live MCP smoke test checking unauth `401`, exact 8 tools, `instructions`, `R007` injection withheld, and `R001` preview → place → cancel. |

### Exact 8 MCP Tools (Sorted)

1. `add_to_cart` (`mode: "add" | "set" | "remove"`, `replace_cart`, `avoid_allergens`, sanitized `notes`, `idempotentHint: false`)
2. `cancel_order` (`destructiveHint: true`, `idempotentHint: true`)
3. `get_menu` (`restaurant_id`, `hide_unsafe=true` default, `hiddenUnsafeCount`, `readOnlyHint: true`)
4. `place_order` (`confirmation_id`, `acknowledged[]`, `avoid_allergens[]`, `destructiveHint: true`, `idempotentHint: true`)
5. `preview_order` (`avoid_allergens[]`, issues `confirmationId` with TTL 300s)
6. `search_restaurants` (dish-level filters, `estimatedTotalPaise`, `limit` 1..25, `readOnlyHint: true`)
7. `track_order` (`order_id`, derived status + timeline, `404`/`NOT_FOUND` cross-user, `readOnlyHint: true`)
8. `view_cart` (items, live vs snapshot prices, fee/GST breakdown, warnings, `requiredAcks`, `sessionAvoidAllergens`, `readOnlyHint: true`)

---

## 3. Bugs Caught & Fixed on Day 3

1. **`exactOptionalPropertyTypes: true` vs SDK `sessionIdGenerator: undefined`:** The SDK types `sessionIdGenerator?: () => string` without `| undefined`. Fixed by omitting `sessionIdGenerator` (stateless mode) with `{ enableJsonResponse: true }`.
2. **`AuthedRequest.auth` name collision with SDK OAuth `AuthInfo`:** Express `req.auth` holds our `AuthenticatedContext`, distinct from the SDK's OAuth `AuthInfo`. Narrowed at the `transport.handleRequest(req as unknown as IncomingMessage, res, req.body)` boundary without altering REST middleware.
3. **Offline sandbox blocked `npm install` (`ENOTFOUND`):** Failed fast in 20s with `--fetch-retries=0 --fetch-timeout=8000`, then installed `@modelcontextprotocol/sdk@^1.12.0` (`1.32.3`) with network access enabled.

---

## 4. Verification Status

- `npm run build` (`shared` → `policy` → `api`): **exit 0**
- `npm run typecheck` (strict TS): **exit 0**
- `node --check scripts/smoke-test-mcp.mjs`: **exit 0**
- `apps/api/src/mcp.test.ts`: **3/3 test groups passed** (all 15 hidden-test rehearsal scenarios green over live HTTP MCP transport)
- Pending after user pushes via GitHub Desktop & Render redeploys:
  - Live Render `/mcp` smoke test **PASSED** (`401` unauth, exact 8 tools + instructions, `R007` injection withheld, live `preview → place → cancel`)! *(Re-push the audit-fix commit to deploy the `isUuid`, double-cancel, and `qty=0` fixes to Render.)*
  - Optional manual verification in **MCP Inspector**, **Cursor**, and **Claude Desktop (`mcp-remote`)** using the configs in `README.md` (and capture screenshots if desired).
  - **Strongly recommended:** Configure free `cron-job.org` 10-min ping on `/healthz` (Render took ~19s to wake from sleep during our audit probe).
  - *Known design note carried into Day 4:* Clearing the last cart item deletes the `carts` row (clearing cart-scoped `session_avoid_allergens`); Genie Day 4 will persist `conversations.avoid_allergens` independently so stated allergens survive cart clears.

---

## 5. Exact Next Steps — Day 4 (Genie Web Agent & Eval Harness)

1. Prepare free LLM API key (`GEMINI_API_KEY` from Google AI Studio, optional `GROQ_API_KEY` backup) in local `.env` (never commit).
2. Scaffold `apps/web` (Next.js App Router, Tailwind, Vercel AI SDK, `@ai-sdk/mcp`):
   - BFF auth storing the user's `tw_...` bearer token in an `httpOnly; SameSite=Lax` cookie (browser never sees the token).
   - Signup/login + profile page (address, 4 diets, allergens, budget).
   - `POST /api/chat` (`maxDuration = 60` for Vercel Hobby): connects to `/mcp` with user token, adds local `ask_clarification` tool (hard-capped at **1 call per turn**), **deterministic cross-turn `avoid_allergens` accumulator**, and **negation-safe `ConfirmationGate`** (blocks `place_order` unless preview was shown, new affirmative user message arrived without edit/negation markers, and explicit second confirmation for `HIGH_VALUE` > ₹2,000).
   - UI: streaming chat, collapsible readable tool-call trace (**G1**), live cart panel, preview card with Confirm / "Confirm ₹X high-value order" buttons, and inline SSE order tracking card (**G3**).
3. Build `evals/` skeleton (runner + user simulator + **standalone independent verifier** reading raw `data/*.json` with zero imports from `packages/policy`).
4. Deploy `apps/web` to **Vercel Hobby** (`sin1` region, **disable Deployment Protection**), add Vercel URL to Render `ALLOWED_ORIGINS`, verify in incognito, write `docs/daily/DAY_4.md`, and tag `day-4`.
