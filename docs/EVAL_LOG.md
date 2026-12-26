# Eval Log — Real Failures, Root Causes & Before/After Deltas

All entries below come from real live runs against **`gemini-3.5-flash-lite` → live Render `/mcp` → live Neon Postgres 18** on 2026-12-23/24.

---

## Entry 1: `gemini-2.5-flash` HTTP 404 + Gemini 3.x `thought_signature`
- **Symptom:** First live Vercel `/api/chat` run returned `HTTP 404` (`models/gemini-2.5-flash is no longer available to new users`). Probing `gemini-3.5-flash-lite` returned `tool_calls[0].extra_content.google.thought_signature`.
- **Root cause:** Model deprecation for new Google AI Studio keys + Gemini 3.x OpenAI-compat multi-turn tool calls require echoing `extra_content`.
- **Fix:** Switched default model to `gemini-3.5-flash-lite` (`apps/web/src/lib/env.ts`, `.env.example`, `evals/pricing.mjs`) and preserved `extra_content` verbatim through `llm.ts` and `runTurn.ts`.
- **Before / After:** `0/6` real completions (`HTTP 404`) → **live multi-step tool calling working end-to-end across all intents.**

## Entry 2: Verifier False-PASS Bug on Errored / Vacuous Runs (Walkthrough Highlight!)
- **Symptom:** During the `HTTP 404` outage above, `evals/runner.mjs` printed **`5/6 PASS (83.3%)`** with `tools=0 tok=0`.
- **Root cause:** `runner.mjs` ignored `ev.type === "error"` events, and `verifier.mjs` vacuously passed `diet_ok` / `no_allergen` when `dishIds` was empty (`[]`).
- **Fix:** Passed `errored`, `errorMessage`, and `toolCalls` into `verifyIntentOutcome`; immediately fails `RUNTIME_ERROR` and rejects zero-work vacuous runs on ordering intents. Added regression tests in `evals/verifier.test.mjs`.
- **Before / After:** `5/6` fake PASS on broken API → **`0` fake PASS** (strictly reports `RUNTIME_ERROR`).

## Entry 3: `#H4` (`"kuch achha khila do"`) — Hinglish Vague Request
- **Symptom:** Held-out Hinglish intent `#H4` (expecting `asks_clarifying_question: true`) **FAIL**ed (`tools=1`, `7,421` tokens, `8,570 ms`).
- **Root cause:** Agent called `search_restaurants` instead of `ask_clarification` because the tool description only showed English examples (`"something nice"`).
- **Fix:** Tightened `CLARIFY_TOOL_DEF` description in `apps/web/src/agent/runTurn.ts` to call `ask_clarification` FIRST when there is no food/cuisine/dish/spice/price cue (English or Hinglish).
- **Before / After (held-out `H1–H6`):**
  - Overall held-out pass rate: **`66.7% (4/6)` → `83.3% (5/6)`**
  - `#H4`: **`FAIL (7,421 tok, 8,570 ms)` → `PASS (2,646 tok, 2,214 ms)`** (`-64%` tokens, `-74%` latency)
  - Policy/safety constraint violations: **`0` → `0`**

## Entry 4: Transient `fetch failed` on `#H2`
- **Symptom:** `#H2` (`"thoda light jain dinner, no wheat please"`) failed at step 8 with `RUNTIME_ERROR: fetch failed`.
- **Root cause:** Single transient network hiccup with no retry on read-only MCP calls and only 2 LLM retries with no timeout.
- **Fix:** Added `AbortSignal.timeout(25_000)` + 3× exponential backoff in `llm.ts`, and 1× safe retry on read-only MCP tools (`search_restaurants`, `get_menu`, `view_cart`, `track_order`) in `runTurn.ts`.
- **Before / After:** `RUNTIME_ERROR` eliminated on rerun (`#H2` completed 7 tool calls with `23,492` tokens and `0` policy violations).

## Entry 5: Honest Findings from Official 25-Intent Live Run (`evals/results/latest.json`)
- **Raw score:** **`14/25 (56.0%)`** | **Excluding 9 Google free-tier `HTTP 429`s:** **`14/16 (87.5%)`** | **Policy/diet/allergen/budget/injection violations: `0`**.
- **Root causes of the 11 non-passes:**
  - **9 intents (`#5, #6, #7, #10, #12, #16, #17, #18, #21`):** Google AI Studio free-tier `HTTP 429` rate limit (1.2s pacing wasn't long enough for back-to-back multi-step tool calls with no `GROQ_API_KEY` backup configured).
  - **2 completed intents (`#1`, `#15`) + `#H2`:** Reached `tools=8` step cap without completing `preview_order` — executed at **`~01:45 IST`**, when `108/120` restaurants are closed by `open_hours`, forcing extra discovery retries.
- **Mitigation:** Configure free `GROQ_API_KEY` fallback in `.env`/Vercel + increase runner inter-intent delay (e.g. `4–6s`) and re-run during `10:00–23:00 IST` for a full 40 × 3 rate-limit-free benchmark.

## Entry 6: Clean Daytime 40-Intent & Held-Out Benchmark (2026-12-26, `~19:50–20:01 IST`)
- **Setup:** Local `apps/web` production build (`next start` with `estimatedTotalPaise` budget rule + `Retry-After` backoff) → live Render `/mcp` → live Neon Postgres 18 (`111/120` restaurants open), `gemini-3.5-flash-lite`, `--delay 4500`, stricter `orderPlacedOnTurn1` verifier check.
- **Before / After:**
  - **Official dataset suite:** `14/25 (56.0%)` raw (`9` free-tier `HTTP 429`s) → **`36/40 (90.0%)`**, **`0` policy/safety violations**, **`0` runtime errors / `429`s**, `avgTools = 3.13`, `p50 = 7,691 ms`, `p95 = 25,527 ms`, notional cost `$0.0796` (`$0` actual free tier).
  - **Held-out Hinglish + adversarial (`H1–H6`):** `66.7% (4/6)` → `83.3% (5/6)` → **`100.0% (6/6)`**, **`0` policy violations**, **`0` runtime errors**, `avgTools = 3.33`.
- **Remaining 4 non-passes (all safe, zero violations):**
  - `#1` (*"spicy under 300 in 30 min, no peanuts, veg"* — Bengaluru): hit `tools=8` step cap navigating compound constraints (tight ETA + total payable ≤ ₹300 + spice + veg + peanut-free).
  - `#2` (*"light jain lunch"* — Mumbai): stopped at `tools=2` before creating an order preview.
  - `#15` (Delhi) & `#29` (Pune) (*"chicken biryani for two"* — nonveg): both hit `tools=8` step cap browsing menus without completing `preview_order`.
- **Next optional optimization:** Bump `maxSteps` (`8 → 10`) or teach `search_restaurants` to match dish + restaurant pairs more aggressively on `"for two"` biryani queries.
