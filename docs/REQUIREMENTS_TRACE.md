# Requirements Traceability Matrix

| Req | Requirement | Planned Code Location | Tests | Status |
|---|---|---|---|---|
| **M1** | Sign up/login, profile (4 diets, allergens, budget), per-user isolation, `POST /api/eval/token` | `apps/api/src/{domain,http}/{auth,middleware}`, `packages/shared` | `api.test.ts` + `orders.test.ts` + live smoke test (Neon + Render) | Complete (live) |
| **M2** | Dish-level search filters, Haversine ETA, cart, order lifecycle simulator, closed-restaurant rejection | `packages/shared/src/{eta,money,clock}`, `apps/api/src/{domain,sim}` | ETA/IST unit + `orders.test.ts` + live smoke test (Neon + Render) | Complete (live) |
| **M3** | Remote Streamable HTTP `/mcp`, exact 8 tools, typed input/output schemas, confirmation ID flow | `apps/api/src/mcp/*` | `mcp.test.ts` (exact 8 tools, schemas, 401/405, 15-task rehearsal) + `smoke-test-mcp.mjs` | Complete (live redeploy pending push) |
| **M4** | Genie streaming agent on `/mcp`, multi-turn edits, `ask_clarification` (max 1/turn), `ConfirmationGate` | `apps/web/app/api/chat`, `apps/web/src/agent` | multi-turn, clarify cap, negation-safe gate | Pending (Day 4) |
| **M5** | Code-level guardrails: diet lattice, allergen fail-closed + word-boundary scan, ₹2,000 + budget acks, injection neutralization | `packages/policy`, domain layer | unit + `property.test.ts` (120,000 cells, 0 violations) + `orders.test.ts` | Complete |
| **M6** | End-to-end eval harness (≥25, target 40 × 3 repeats), independent verifier, README metrics | `evals/` | verifier unit tests, live eval run | Pending (Day 4–5) |
| **G1** | Streaming replies + readable tool-call trace + live cart panel | `apps/web` | UI smoke | Pending (Day 4) |
| **G2** | Preference memory ("your usual?") as suggestion only | `apps/api/src/domain/preferences` | unit | Pending (Day 5) |
| **G3** | Live order tracking pushed over SSE | `apps/api/src/http/server` (`/api/orders/:id/stream`), `apps/web` | 404 isolation passing; UI card pending Day 4 | API complete (Day 2) |
| **Bonus** | Hinglish, time-of-day suggestions (voice deferred if flaky) | `apps/web/src/agent`, `evals/` | eval cases | Pending (Day 5) |
| **Eng** | Monorepo, strict TS, CI + gitleaks, deploy, docs, build log | `.github/workflows/ci.yml`, `README.md`, `ARCHITECTURE.md`, `docs/*` | CI, live smoke | In progress (Day 1–5) |
