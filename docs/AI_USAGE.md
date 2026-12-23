# AI Usage Log

Honest running log of AI assistance used during the 5-day build: what AI generated, what was reviewed/changed, and how it was verified.

| Date | Area | How AI was used | Human review / verification |
|---|---|---|---|
| 2026-12-21 | Planning & Review | Analyzed the 5-day build plan in depth, surfaced architectural contradictions and edge cases (replay order, `avoid_allergens` persistence, `cart_hash` scope, allergen false positives, MCP/grader rate-limit gotchas). | Folded fixes into revised `PLAN.md` and `docs/DECISIONS.md`. |
| 2026-12-21 | Day 1 Foundation | Scaffolded repo docs, monorepo configs, CI workflow, `@twiggy/shared`, `@twiggy/policy`, and unit tests. | Verified via `npm run build`, `npm run typecheck`, and `npm test` (12/12 passing). Caught and fixed alphabetical workspace build ordering (`policy` before `shared`). |
| 2026-12-21 | Day 1 Dataset Audit & API | Audited official `twiggy_genie_v1` dataset, fixed 2 missed prompt-injection patterns (`R007`, `R077`), documented $0 stack (ADR-011), and built `apps/api` (schema, migration, seed, auth, `/api/eval/token`, search/menu). | Verified via `scripts/audit-dataset.mjs` (8/8 flagged, 0 false positives across 3,000 dishes), `npm run build`, `npm run typecheck`, and `npm test` (17/17 passing). |
| 2026-12-22 | Day 2 Commerce & Hardening | Built cart service, 6-check confirmation flow (replay-before-hash), timestamp simulator, SSE stream, `PgRepository` atomic tx, root `.env` loader, 120k-cell property test, and adversarial tests. | Caught & fixed real-data delivery-radius bug (`10 -> 20 km` so `R001`/`D0001` are reachable) and policy-before-radius error order; verified 22/22 tests passing. |
| 2026-12-23 | Day 3 MCP Server | Built stateless Streamable HTTP `/mcp` server (`instructions.ts`, `server.ts`, `httpHandler.ts`) with exact 8 tools, typed zod schemas, `isError` hygiene, 15-task SDK rehearsal suite, live MCP smoke script, client configs, and `DAY_3.md`. | Verified `npm run build`, `npm run typecheck`, `mcp.test.ts` (3/3 groups, 15 rehearsal scenarios), and regression tests. Fixed `exactOptionalPropertyTypes` and `AuthInfo` type clashes. |
