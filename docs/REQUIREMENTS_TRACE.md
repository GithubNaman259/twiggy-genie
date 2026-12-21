# Requirements Traceability Matrix

| Req | Requirement | Planned Code Location | Tests | Status |
|---|---|---|---|---|
| **M1** | Sign up/login, profile (address, 4 diets, allergens, budget), per-user isolation, `POST /api/eval/token` | `apps/api/src/{domain,http}/{auth,middleware}`, `packages/shared` | `api.test.ts` (4 diets, aliases, 400s, logout revocation); order isolation Day 2 | Day 1 code complete |
| **M2** | Dish-level search filters, Haversine ETA, cart, order lifecycle simulator, closed-restaurant rejection | `packages/shared/src/{eta,money,clock}`, `apps/api/src/domain/catalog` | ETA/IST unit + search/menu integration passing; cart/order/sim Day 2 | In progress (Day 1–2) |
| **M3** | Remote Streamable HTTP `/mcp`, exact 8 tools, typed input/output schemas, confirmation ID flow | `apps/api/src/mcp` | contract suite, confirmation flow, 3 real clients | Pending (Day 3) |
| **M4** | Genie streaming agent on `/mcp`, multi-turn edits, `ask_clarification` (max 1/turn), `ConfirmationGate` | `apps/web/app/api/chat`, `apps/web/src/agent` | multi-turn, clarify cap, negation-safe gate | Pending (Day 4) |
| **M5** | Code-level guardrails: diet lattice, allergen fail-closed + word-boundary scan, ₹2,000 + budget acks, injection neutralization | `packages/policy`, domain layer | unit, property tests (3,000 dishes), injection suite | In progress (Day 1–2) |
| **M6** | End-to-end eval harness (≥25, target 40 × 3 repeats), independent verifier, README metrics | `evals/` | verifier unit tests, live eval run | Pending (Day 4–5) |
| **G1** | Streaming replies + readable tool-call trace + live cart panel | `apps/web` | UI smoke | Pending (Day 4) |
| **G2** | Preference memory ("your usual?") as suggestion only | `apps/api/src/domain/preferences` | unit | Pending (Day 5) |
| **G3** | Live order tracking pushed over SSE | `apps/api/src/http/orders`, `apps/web` | SSE test | Pending (Day 4) |
| **Bonus** | Hinglish, time-of-day suggestions (voice deferred if flaky) | `apps/web/src/agent`, `evals/` | eval cases | Pending (Day 5) |
| **Eng** | Monorepo, strict TS, CI + gitleaks, deploy, docs, build log | `.github/workflows/ci.yml`, `README.md`, `ARCHITECTURE.md`, `docs/*` | CI, live smoke | In progress (Day 1–5) |
