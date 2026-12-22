# Twiggy Genie

Commerce API, remote **Streamable HTTP MCP server**, and **Genie web agent** for safe, policy-enforced food ordering across 6 Indian cities.

> **Build status:** Day 1 foundation in progress. See [docs/BUILD_LOG.md](docs/BUILD_LOG.md) for the step-by-step log of what succeeded, what went wrong, and how each issue was fixed.

## Architecture Overview

See [ARCHITECTURE.md](ARCHITECTURE.md) for full system and ER diagrams, and [docs/DECISIONS.md](docs/DECISIONS.md) for ADRs.

- **`packages/shared`**: Shared zod schemas, enums, city aliases, integer-paise money & GST helpers, `Clock` abstraction, Haversine ETA math, error codes.
- **`packages/policy`**: Pure, side-effect-free guardrail engine (diet lattice, word-boundary + exclusion allergen matching, open-now check, budget & ₹2,000 high-value rules, prompt-injection scanner/neutralizer).
- **`apps/api`** *(planned Day 1–3)*: Express API + Drizzle/Postgres + order simulator + `POST /api/eval/token` + stateless Streamable HTTP `/mcp` (exact 8 tools).
- **`apps/web`** *(planned Day 4)*: Next.js App Router BFF + streaming Genie agent consuming `/mcp` + `ask_clarification` + `ConfirmationGate` + live cart panel + trace.
- **`evals/`** *(planned Day 4–5)*: End-to-end eval runner + standalone verifier reading raw `data/*.json`.

## Feature Status

| ID | Feature | Status |
|---|---|---|
| M1 | Sign up/login, profile (4 diets, allergens, budget, city), per-user isolation, `POST /api/eval/token` | Day 1 complete (live DB deploy pending `.env`) |
| M2 | Search filters, Haversine ETA, carts, orders, timestamp-derived simulator, closed-restaurant guard | Day 2 complete (live Neon migration pending `DATABASE_URL`) |
| M3 | Remote `/mcp` (exact 8 tools, typed schemas, confirmation ID flow) | Planned (Day 3) |
| M4 | Genie agent on `/mcp`, multi-turn edits, `ask_clarification`, `ConfirmationGate` | Planned (Day 4) |
| M5 | Code-level policy engine (`packages/policy`) + injection defense | Complete (8/8 injections flagged, 0 false positives, 120k-cell property test passing) |
| M6 | Eval runner (≥25 / 40 intents × 3 repeats) + independent verifier | Planned (Day 4–5) |
| G1 | Streaming replies + readable tool-call trace + live cart panel | Planned (Day 4) |
| G2 | Preference memory ("your usual?") | Planned (Day 5) |
| G3 | Live order tracking over SSE | Planned (Day 4) |
| Bonus | Hinglish & time-of-day suggestions | Planned (Day 5) |

## Try It in 60 Seconds

> Live URLs will be added after Day 1/Day 4 deployments.

```bash
# 1. Copy environment template
cp .env.example .env

# 2. Install dependencies & run checks (npm workspaces, Node 22+)
npm install
npm run typecheck
npm test
```

## Repo Documentation

- [PLAN.md](PLAN.md) — Revised 5-day plan
- [ARCHITECTURE.md](ARCHITECTURE.md) — System & ER diagrams, invariants, trade-offs
- [docs/BUILD_LOG.md](docs/BUILD_LOG.md) — Step-by-step log (succeeded / went wrong / fix)
- **Daily Handoff Snapshots** (full engineer/AI-agent context per day): [Day 1](docs/daily/DAY_1.md) · [Day 2](docs/daily/DAY_2.md)
- [docs/DECISIONS.md](docs/DECISIONS.md) — Architecture Decision Records (ADRs)
- [docs/API_REFERENCE.md](docs/API_REFERENCE.md) — Complete REST endpoint reference & error contract
- [docs/DATASET_NOTES.md](docs/DATASET_NOTES.md) — Audited `twiggy_genie_v1` dataset notes (`data/`)
- [docs/REQUIREMENTS_TRACE.md](docs/REQUIREMENTS_TRACE.md) — Requirement → code → test matrix
- [docs/EVAL_LOG.md](docs/EVAL_LOG.md) — Failure → root cause → fix → delta log
- [docs/AI_USAGE.md](docs/AI_USAGE.md) — Running log of AI assistance

## Eval Results

_Pending Day 4–5 eval runs (`evals/results/latest.json` will auto-populate this table)._
