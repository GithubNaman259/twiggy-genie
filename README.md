# Twiggy Genie

> **Live Website (Try Genie in 1 Click — incognito-ready):** **https://twiggy-genie-iota-two.vercel.app**
> **Commerce API:** https://twiggy-genie-api-e627.onrender.com · **Remote MCP (`/mcp`):** https://twiggy-genie-api-e627.onrender.com/mcp

Commerce API, remote **Streamable HTTP MCP server**, and **Genie web agent** for safe, policy-enforced food ordering across 6 Indian cities.

> **Build status:** All 5 days complete and deployed live on a **$0 free stack**. See [docs/BUILD_LOG.md](docs/BUILD_LOG.md) for the step-by-step log of what succeeded, what went wrong, and how each issue was fixed.

## Architecture Overview

See [ARCHITECTURE.md](ARCHITECTURE.md) for full system and ER diagrams, and [docs/DECISIONS.md](docs/DECISIONS.md) for ADRs.

- **`packages/shared`**: Shared zod schemas, enums, city aliases, integer-paise money & GST helpers, `Clock` abstraction, Haversine ETA math, error codes.
- **`packages/policy`**: Pure, side-effect-free guardrail engine (diet lattice, word-boundary + exclusion allergen matching, open-now check, budget & ₹2,000 high-value rules, prompt-injection scanner/neutralizer).
- **`apps/api`**: Express API + Drizzle/Postgres + order simulator + `POST /api/eval/token` + stateless Streamable HTTP `/mcp` (exact 8 tools).
- **`apps/web`**: Next.js App Router BFF + streaming Genie agent consuming `/mcp` + `ask_clarification` + `ConfirmationGate` + live cart panel + trace.
- **`evals/`**: End-to-end eval runner + standalone verifier reading raw `data/*.json`.

## Feature Status

| ID | Feature | Status |
|---|---|---|
| M1 | Sign up/login, profile (4 diets, allergens, budget, city), per-user isolation, `POST /api/eval/token` | Complete — verified live against Neon Postgres 18 |
| M2 | Search filters, Haversine ETA, carts, orders, timestamp-derived simulator, closed-restaurant guard | Complete — verified live against Neon Postgres 18 |
| M3 | Remote `/mcp` (exact 8 tools, typed schemas, confirmation ID flow) | Complete — verified live on Render (`smoke-test-mcp.mjs` PASSED) |
| M4 | Genie agent on `/mcp`, multi-turn edits, `ask_clarification`, `ConfirmationGate` | Complete — deployed on Vercel Hobby (`gemini-3.5-flash-lite` + `thought_signature` fix) |
| M5 | Code-level policy engine (`packages/policy`) + injection defense | Complete (8/8 injections flagged, 0 false positives, 120k-cell property test passing) |
| M6 | Eval runner (≥25 / 40 intents × 3 repeats) + independent verifier | Complete — live 25-intent & held-out runs published in [docs/EVAL_LOG.md](docs/EVAL_LOG.md) |
| G1 | Streaming replies + readable tool-call trace + live cart panel | Complete (`/genie`) |
| G2 | Preference memory ("your usual?") | Complete (`GET /api/preferences` + Genie suggestion chip, never auto-orders) |
| G3 | Live order tracking over SSE | Complete (API + inline Genie card + `/track/[orderId]`) |
| Bonus | Hinglish & time-of-day suggestions | Complete (English/Hinglish allergens + confirmation + IST meal chips + held-out eval suite) |

## Live Deployment ($0 Free Stack)

- **Commerce API (Render Free, Singapore):** `https://twiggy-genie-api-e627.onrender.com`
- **Health check:** `https://twiggy-genie-api-e627.onrender.com/healthz`
- **Database (Neon Postgres 18 Free, Singapore):** `120` restaurants, `3,000` dishes, `8` neutralized prompt injections seeded.
- **MCP Server (`/mcp`):** `https://twiggy-genie-api-e627.onrender.com/mcp` (verified live via `scripts/smoke-test-mcp.mjs`).
- **Genie Web UI (Vercel Hobby, `sin1`):** `https://twiggy-genie-iota-two.vercel.app` (incognito-ready, 1-click demo login).

## Connect an MCP Client (Inspector, Cursor, Claude Desktop)

First mint a fresh bearer token via `POST /api/eval/token` (see snippet below).

- **MCP Inspector:** Transport `Streamable HTTP`, URL `https://twiggy-genie-api-e627.onrender.com/mcp`, Header `Authorization: Bearer <TOKEN>`.
- **Cursor (`~/.cursor/mcp.json`):**
  ```json
  {
    "mcpServers": {
      "twiggy-genie": {
        "url": "https://twiggy-genie-api-e627.onrender.com/mcp",
        "headers": { "Authorization": "Bearer <TOKEN>" }
      }
    }
  }
  ```
- **Claude Desktop (`claude_desktop_config.json`, via `mcp-remote`):**
  ```json
  {
    "mcpServers": {
      "twiggy-genie": {
        "command": "npx",
        "args": [
          "-y",
          "mcp-remote",
          "https://twiggy-genie-api-e627.onrender.com/mcp",
          "--header",
          "Authorization: Bearer <TOKEN>"
        ]
      }
    }
  }
  ```

## Try It in 60 Seconds (Test Logins & Local Setup)

| Method | Credentials / Endpoint | Notes |
|---|---|---|
| **1-click Demo UI** | Open `https://twiggy-genie-iota-two.vercel.app` → **Try Demo in 1 Click** | Creates an isolated eval user (`Bengaluru · veg · avoiding peanut · ₹500 budget`) via `POST /api/eval/token` stored in an `httpOnly` cookie |
| **Fresh Bearer Token (`curl`)** | `POST /api/eval/token` (snippet below) | Works with any `diet` (`veg`, `jain`, `eggetarian`, `nonveg`), `allergens`, `city`, and `budget` (no pre-seeded shared password required) |
| **Standard Signup/Login** | `/auth` (`POST /api/auth/signup`, `POST /api/auth/login`) | Password-hashed accounts (isolated per user) |

```bash
# Get a fresh test bearer token (works with all 4 diets: veg, jain, eggetarian, nonveg)
curl -X POST https://twiggy-genie-api-e627.onrender.com/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'

# Local development
cp .env.example .env
npm install
npm run build
npm run typecheck
npm test
```

## Repo Documentation

- [PLAN.md](PLAN.md) — Revised 5-day plan
- [ARCHITECTURE.md](ARCHITECTURE.md) — System & ER diagrams, invariants, trade-offs
- [docs/BUILD_LOG.md](docs/BUILD_LOG.md) — Step-by-step log (succeeded / went wrong / fix)
- **Daily Handoff Snapshots** (full engineer/AI-agent context per day): [Day 1](docs/daily/DAY_1.md) · [Day 2](docs/daily/DAY_2.md) · [Day 3](docs/daily/DAY_3.md) · [Day 4](docs/daily/DAY_4.md) · [Day 5](docs/daily/DAY_5.md)
- [docs/DESIGN.md](docs/DESIGN.md) — Twiggy brand, colors, typography & UX specification
- [docs/WALKTHROUGH_NOTES.md](docs/WALKTHROUGH_NOTES.md) — Walkthrough prep notes & honest limitations
- [docs/DECISIONS.md](docs/DECISIONS.md) — Architecture Decision Records (ADRs 001–011)
- [docs/API_REFERENCE.md](docs/API_REFERENCE.md) — Complete REST endpoint reference & error contract
- [docs/DATASET_NOTES.md](docs/DATASET_NOTES.md) — Audited `twiggy_genie_v1` dataset notes (`data/`)
- [docs/REQUIREMENTS_TRACE.md](docs/REQUIREMENTS_TRACE.md) — Requirement → code → test matrix
- [docs/EVAL_LOG.md](docs/EVAL_LOG.md) — Failure → root cause → fix → delta log
- [docs/AI_USAGE.md](docs/AI_USAGE.md) — Running log of AI assistance

## Eval Results

<!-- EVAL_RESULTS_START -->
Model: `gemini-3.5-flash-lite` · Intents: **40** · Repeats: **1** · Generated: `2026-12-26T14:31:42.330Z`

| Metric | Result |
|---|---|
| Task success rate | **90.0%** (single run) |
| Constraint violations | **0** |
| Avg tool calls / intent | 3.13 |
| Latency (p50 / p95) | 7691 ms / 25527 ms |
| Notional cost / run (actual $0 free tier) | $0.0796 |
<!-- EVAL_RESULTS_END -->

> **Clean daytime run (`~19:50–20:01 IST`, 111/120 restaurants open, `4.5s` pacing + `Retry-After` backoff):** **`36/40 (90.0%)`** passed with **`0` policy/diet/allergen/budget/injection violations** and **`0` runtime errors / `HTTP 429`s** (up from `14/25 = 56.0%` raw with 9 free-tier `429`s). The 4 non-passes (`#1`, `#2`, `#15`, `#29`) all stopped before `preview_order` with zero safety violations (3 hit the 8-step cap).
>
> **Dev-holdout Hinglish + adversarial suite (`evals/heldout_intents.json`, `H1–H6`, tuned after observing `#H4`):** improved **`66.7% (4/6)` → `83.3% (5/6)` → `100.0% (6/6)`** (`0` policy violations, `0` runtime errors, `avgTools = 3.33`). Full before/after history in [docs/EVAL_LOG.md](docs/EVAL_LOG.md).

## Honest Limitations

- On `/mcp`, `confirmation_id` enforces **preview-before-place on the exact cart** (not human consent, since automated hidden tests call it directly). Human consent on Genie is enforced in code by `ConfirmationGate`.
- `/genie` persists multi-turn chat history and accumulated `avoid_allergens` in user-scoped `sessionStorage` within the tab (Postgres `conversations`/`messages` tables exist in the schema for cross-device sync in a future release).
- Rate limiting is in-memory (single free-tier Render instance) rather than Redis.
- Render free tier sleeps after 15 min idle unless kept warm with a free external ping (`cron-job.org` on `/healthz`).
- `POST /api/eval/token` is public by required contract; mitigated via `is_eval`, 7-day TTL, and `120/min/IP` rate limiting (`trust proxy = 1`).
