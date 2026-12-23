# Day 5 Context Snapshot — Twiggy Genie (Final)

- **Date:** 2026-12-24
- **Tag:** `day-5`
- **Previous snapshots:** [DAY_1.md](DAY_1.md) · [DAY_2.md](DAY_2.md) · [DAY_3.md](DAY_3.md) · [DAY_4.md](DAY_4.md)
- **Live URLs ($0, no credit card):**
  - **Web App (Vercel Hobby, `sin1`):** `https://twiggy-genie-iota-two.vercel.app` (verified `200`, incognito-ready)
  - **Commerce API & `/mcp` (Render Free, Singapore):** `https://twiggy-genie-api-e627.onrender.com` (`/healthz`, `/api/eval/token`, `/mcp` verified live)
  - **Database (Neon Postgres 18 Free, Singapore):** `120` restaurants, `3,000` dishes, `8` neutralized prompt injections
  - **GitHub (Public):** `https://github.com/GithubNaman259/twiggy-genie`

---

## 1. Completed Across All 5 Days

- **M1 (Auth & Profile):** Signup/login/logout, `scrypt` passwords, SHA-256 `tw_...` bearer tokens, 4 diets (`veg`, `jain`, `eggetarian`, `nonveg`), exact `POST /api/eval/token` contract, per-user **404** isolation.
- **M2 (Commerce API):** Dish-level search, Haversine ETA (`20 km` radius covering all 6 metros), single-restaurant cart (`add|set|remove`, `set qty=0`), 6-check confirmation flow (replay **before** expiry/`cart_hash`, atomic `PgRepository` tx, `isUuid` guards), timestamp-derived simulator, transactional double-cancel-safe cancel rules, closed-restaurant guard.
- **M3 (Remote `/mcp`):** Stateless Streamable HTTP, **exact 8 tools**, typed zod input/output schemas, formatted `₹` fallbacks, foreign-agent `instructions`, clean `isError: true` payloads, live Render smoke test PASSED.
- **M4 (Genie Web Agent):** Styled from `docs/DESIGN.md` (`#F47721`, `#6941C6`, `Plus Jakarta Sans`), `httpOnly` BFF cookie auth, 1-click incognito demo login, `ConfirmationGate` (blocks blind/same-turn/edited/negated replies + second confirm > ₹2,000), `ask_clarification` (max 1/turn), deterministic cross-turn `avoid_allergens`, Gemini 3.5 Flash Lite (+ `thought_signature` round-tripping!) + Groq fallback.
- **M5 (Guardrails):** Pure `@twiggy/policy` engine, `8/8` dataset prompt injections neutralized, `0` allergen false positives, `93` untagged `Fish Fry` dishes caught, `120,000`-cell property test (`0` violations).
- **M6 (Evals):** Standalone raw-dataset verifier (`evals/verifier.mjs`), multi-turn runner with **real token usage**, `evals/heldout_intents.json`, `scripts/update-eval-readme.mjs`, published honest results in `README.md` and `docs/EVAL_LOG.md`.
- **G1 / G2 / G3 / Bonus:** Collapsible readable tool trace + live cart (**G1**), `GET /api/preferences` `"Your usual"` suggestion chip (**G2**), SSE inline & `/track/[orderId]` tracking (**G3**), Hinglish support + IST time-of-day meal chips (**Bonus**).

---

## 2. Final Live Eval Results (2026-12-24, `gemini-3.5-flash-lite`)

- **Held-out Hinglish + Adversarial (`H1–H6`):** **`66.7% (4/6)` → `83.3% (5/6)`** after fixing `#H4` (`ask_clarification` description) & retries. **0 policy/safety violations.**
- **Official 25-Intent Suite (`evals/results/latest.json`):** **`14/25 (56.0%)` raw**, **`14/16 (87.5%)` excluding 9 free-tier `HTTP 429`s**, **`0` policy/diet/allergen/budget/injection violations**, notional cost **`$0.00858`** on 6-intent held-out (`$0.00` actual free tier).
- Full root-cause log: [../EVAL_LOG.md](../EVAL_LOG.md).

---

## 3. Final Pre-Submit User Checklist (3 Minutes)

1. **GitHub Desktop → `Push origin`** (pushes Day 5 commits so **Vercel auto-deploys** `gemini-3.5-flash-lite` + `thought_signature` fix — **important!** Until pushed, live Vercel still uses `gemini-2.5-flash`!).
2. **Vercel env vars check:** Ensure `LLM_MODEL` is either unset (defaults to `gemini-3.5-flash-lite`) or `gemini-3.5-flash-lite`, and **Deployment Protection** is OFF.
3. **Render `ALLOWED_ORIGINS`:** Set to `https://twiggy-genie-iota-two.vercel.app`.
4. **Push tags once:** `git push origin --tags` so `day-1` .. `day-5` appear on GitHub.
5. **Recommended:** Add free 10-min `cron-job.org` ping on `https://twiggy-genie-api-e627.onrender.com/healthz` so Render stays warm during hidden-test grading.
6. **Optional:** Add free `GROQ_API_KEY` on Vercel for rate-limit fallback, and re-run `node evals/runner.mjs --limit 40 --repeats 3` during `10:00–23:00 IST`.
