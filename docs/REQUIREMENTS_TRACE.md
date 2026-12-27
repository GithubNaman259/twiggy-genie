# Requirements Traceability Matrix

| Req | Requirement | Code Location | Tests | Status |
|---|---|---|---|---|
| **M1** | Sign up/login, profile (4 diets, allergens, budget), per-user isolation, `POST /api/eval/token` | `apps/api/src/{domain,http}/{auth,middleware}`, `packages/shared` | `api.test.ts` + `orders.test.ts` + live smoke test (Neon + Render) | Complete (live) |
| **M2** | Dish-level search filters, Haversine ETA, cart, order lifecycle simulator, closed-restaurant rejection | `packages/shared/src/{eta,money,clock}`, `apps/api/src/{domain,sim}` | ETA/IST unit + `orders.test.ts` + live smoke test (Neon + Render) | Complete (live) |
| **M3** | Remote Streamable HTTP `/mcp`, exact 8 tools, typed input/output schemas, confirmation ID flow | `apps/api/src/mcp/*` | `mcp.test.ts` (exact 8 tools, 15-task rehearsal) + live Render `smoke-test-mcp.mjs` | Complete (live) |
| **M4** | Genie streaming agent on `/mcp`, multi-turn edits, `ask_clarification` (max 1/turn), `ConfirmationGate` | `apps/web/src/agent/*`, `apps/web/src/app/api/chat` | `agent.test.ts` (5/5) + live evals (`gemini-3.5-flash-lite` + Render `/mcp`) | Complete (live) |
| **M5** | Code-level guardrails: diet lattice, allergen fail-closed + word-boundary scan, ₹2,000 + budget acks, injection neutralization | `packages/policy`, domain layer | unit + `property.test.ts` (120,000 cells, 0 violations) + `orders.test.ts` | Complete |
| **M6** | End-to-end eval harness (≥25; 40 intents run × 1 repeat), independent verifier, README metrics | `evals/*`, `scripts/update-eval-readme.mjs` | `verifier.test.mjs` (2/2) + live **40-intent (`90.0%`, 1 run, 0 violations)** & **dev-holdout (`100%`, tuned)** runs | Complete (published in README) |
| **G1** | Streaming replies + readable tool-call trace + live cart panel | `apps/web/src/app/genie`, `agent/trace.ts` | `agent.test.ts` + `next build` | Complete |
| **G2** | Preference memory ("your usual?") as suggestion only | `apps/api/src/domain/preferences.ts`, `apps/web/src/app/api/preferences` | `orders.test.ts` (excludes cancelled, isolated per user) | Complete |
| **G3** | Live order tracking pushed over SSE | `apps/api/src/http/server`, `apps/web/src/components/OrderTrackerCard.tsx` | 404 isolation + `next build` | Complete |
| **Bonus** | Hinglish, time-of-day suggestions | `apps/web/src/lib/timeOfDay.ts`, `agent/{allergens,confirmationGate}.ts`, `evals/heldout_intents.json` | `agent.test.ts` (Hinglish + IST meal periods) | Complete |
| **Eng** | Monorepo, strict TS, CI + gitleaks, deploy, docs, build log | `.github/workflows/ci.yml`, `README.md`, `ARCHITECTURE.md`, `docs/*` | CI, live smoke | Complete (Day 1–5) |
