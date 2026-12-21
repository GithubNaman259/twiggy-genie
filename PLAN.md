# Twiggy Genie: Revised 5-Day Build Plan

> Deliverables: **Twiggy Commerce API + Twiggy MCP server + Genie web agent**, evaluated by an AI reviewer, 15 hidden MCP tasks, and a walkthrough (50% project + 50% walkthrough).
> All architecture fixes from the pre-build review are folded into this revision. Detailed rationale lives in [docs/DECISIONS.md](docs/DECISIONS.md).

## Key Architectural Fixes Incorporated (vs. initial draft)

1. **`place_order` replay ordering:** Check `consumed_at` + `order_id` *immediately* after user-ownership verification, before `expires_at` and `cart_hash`, so double-submit replays return `idempotent_replay: true` even after the cart is cleared. Clear cart inside the same DB transaction.
2. **Honest confirmation threat model:** On `/mcp`, `confirmation_id` enforces *preview-before-place on the exact cart* (not human consent, since automated hidden tests call it directly). Human consent on Genie is enforced by `ConfirmationGate` in `apps/web`.
3. **Cross-turn `avoid_allergens` persistence:** Accumulate user-stated allergens deterministically inside Genie and support additive session/cart-level exclusions so follow-up turns never silently drop them.
4. **Complete `cart_hash`:** Hash restaurant, sorted items + price snapshots + notes, fee breakdown + total, policy-relevant profile fields (diet, allergens, budget, address/coords), and `required_acks`.
5. **Allergen word-boundary + exclusion scanning:** Use word boundaries and explicit exclusions (`eggplant`, `butternut`, `nutmeg`, `water chestnut`) and audit false positives across all 3,000 dishes.
6. **Grader-safe MCP & HTTP hardening:** `trust proxy`, generous `/api/eval/token` burst limits (120/min/IP) so a single-IP grader isn't `429`'d; conditional `Origin` validation (allow absent `Origin` for non-browser clients); omit `WWW-Authenticate: resource_metadata` until OAuth metadata endpoint exists; omit `outputSchema`-validated `structuredContent` on `isError: true`; log redaction for tokens/passwords.
7. **Additional injection surfaces:** Guard `cart_items.notes` and G2 preference memory; keep `description_raw` isolated via explicit column allowlists (never `select()`).
8. **Budget semantics clarity:** Profile budget & ₹2,000 threshold check **total payable** (integer paise, `Math.round(subtotalPaise * 0.05)` GST); accumulate both `OVER_BUDGET` and `HIGH_VALUE` in `required_acks`; document `max_price` as dish price with `estimated_total_paise` hint.
9. **Independent eval verifier & schedule hygiene:** Verifier reads raw `data/*.json` with standalone rules (no shared `packages/policy` or `packages/shared` helpers); keep a held-out synthetic adversarial set; prioritize Hinglish + time-of-day over flaky browser Web Speech API; co-locate Vercel, API, and DB in one region; set `maxDuration` on `/api/chat`.
10. **Tooling reality:** Local environment has Node v22.14.0 + npm 10.9.2 (no `pnpm`/`docker`/`gitleaks` installed locally), so the monorepo uses **npm workspaces** for zero-friction builds across Windows, CI, Vercel, and container hosts.

## 5-Day Schedule (honest commits, tagged `day-1` .. `day-5`)

- **Day 1:** Repo scaffold, CI, docs (`BUILD_LOG.md`, `DECISIONS.md`, `REQUIREMENTS_TRACE.md`, `DATASET_NOTES.md`, `AI_USAGE.md`), `packages/shared`, `packages/policy` + unit tests. Once official dataset is in `data/`: audit + 40-intent classification + Drizzle schema + idempotent seed + auth + `/api/eval/token` + search/ETA + deploy API & DB.
- **Day 2:** Cart (single-restaurant, price snapshots), totals/fees, `order_previews` + 6-check confirmation flow, orders, cancel rules (transactional), timestamp-derived simulator, `order_events`, SSE, property tests over 3,000 dishes, isolation & TOCTOU tests.
- **Day 3:** Stateless Streamable HTTP `/mcp`, exact 8 tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`), schemas, instructions, error hints, contract tests, 15 hidden-test rehearsal tasks, verification in MCP Inspector / Cursor / Claude Desktop (`mcp-remote`).
- **Day 4:** Next.js Genie UI + BFF (httpOnly cookie), streaming chat `/api/chat`, `ask_clarification` (max 1/turn), negation-safe `ConfirmationGate`, tool trace (G1), live cart panel, preview card (with explicit high-value confirmation), eval harness + independent verifier skeleton, Vercel deploy (protection off).
- **Day 5:** Full eval run (≥25 / target 40 × 3 repeats), `docs/EVAL_LOG.md` fixes & before/after deltas, G2 preference memory, G3 SSE inline tracking card (if not finished Day 4), Hinglish + time-of-day bonus, final README/ARCHITECTURE/trace, full-history secrets audit, live smoke test, walkthrough rehearsal.
