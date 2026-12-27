# Twiggy Genie — Architecture

## System Diagram

```mermaid
flowchart LR
  subgraph Clients
    CD["Claude Desktop / Cursor / MCP Inspector"]
    HT["Hidden-test MCP agent"]
    BR["Browser (Genie UI)"]
  end

  subgraph Web["apps/web (Next.js App Router, Vercel)"]
    UI["Chat UI + Live Cart + Tool Trace"]
    BFF["/api/chat (Genie Agent, AI SDK)"]
    GATE["ConfirmationGate + ask_clarification"]
  end

  subgraph API["apps/api (Node 22 + Express, always-on)"]
    MCP["/mcp (Streamable HTTP, stateless, 8 tools)"]
    REST["/api/* (Auth, Profile, Search, Cart, Orders, SSE)"]
    EVT["POST /api/eval/token"]
    DOM["Domain Services"]
    POL["packages/policy (pure safety engine)"]
    SIM["Order Simulator (timestamp-derived)"]
  end

  DB[(Postgres)]
  LLM[(LLM Provider)]

  CD -- "Bearer tw_..." --> MCP
  HT -- "Bearer tw_..." --> MCP
  BR --> UI --> BFF
  BFF -- "Bearer (httpOnly cookie -> BFF)" --> MCP
  BFF --> LLM
  BFF --- GATE
  UI -- "SSE tracking" --> REST
  MCP --> DOM
  REST --> DOM
  EVT --> DOM
  DOM --> POL
  DOM --> SIM
  DOM --> DB
```

**Core seam:** MCP and REST are thin adapters over identical domain services. `packages/policy` sits inside the domain layer, so neither adapter nor any LLM can bypass safety rules.

## Data Model (Postgres / Drizzle)

```mermaid
erDiagram
  users ||--o{ auth_tokens : has
  users ||--|| profiles : has
  users ||--o| carts : has_active
  users ||--o{ orders : places
  users ||--o{ order_previews : requests
  users ||--o{ conversations : owns
  users ||--o{ guardrail_log : triggers
  restaurants ||--o{ dishes : serves
  restaurants ||--|| restaurant_audit : audits
  restaurants ||--o{ carts : fulfills
  restaurants ||--o{ orders : fulfills
  carts ||--o{ cart_items : contains
  orders ||--o{ order_items : contains
  orders ||--o{ order_events : logs
  conversations ||--o{ messages : contains
```

- All money is **integer paise**.
- Raw restaurant descriptions live strictly in `restaurant_audit`, excluded from all API/MCP `SELECT` allowlists.
- `order_previews` stores single-use `confirmation_id`, SHA-256 `cart_hash`, `required_acks`, `expires_at`, `consumed_at`, and `order_id`; `guardrail_log` records blocks/warnings/sanitizations.
- G2 preferences (`GET /api/preferences`) are computed on the fly from non-cancelled `orders` + `order_items` (no separate table).
- Every user-owned query requires `user_id`; cross-user access returns `404`.

## Key Invariants

1. **Diet & Allergens (`M5`):** `veg ⊂ eggetarian ⊂ nonveg`; `jain = veg && jain_friendly`. Allergens union profile + session/request `avoid_allergens` (additive only) and **fail closed** when dish allergen data is missing.
2. **Confirmation Flow (`M3`):** `place_order` verifies ownership → **idempotent replay** → expiry → full policy re-check (TOCTOU) → complete `cart_hash` → `required_acks ⊆ acknowledged` → atomic single-use `consumed_at` + order insert + cart clear in one DB transaction.
3. **Human Consent (`M4`):** Enforced in Genie by `ConfirmationGate` (requires preview shown + new affirmative user message with negation/edit rejection; explicit second confirmation in a **new user turn** for `HIGH_VALUE` > ₹2,000). On `/mcp`, `confirmation_id` enforces preview-before-place on the exact cart.
4. **Prompt-Injection Defense (`M5`):** Flagged free text is replaced with a neutral placeholder (never partially stripped) across restaurant/dish text, and user-provided `cart_items.notes` / preference memory are treated as untrusted data.
5. **Real-Time Cancel Window (`M2`):** Order states `PLACED` (`0–60s`) and `ACCEPTED` (`60–120s`) run in **real time** (not divided by `SIM_SPEED`), guaranteeing at least a 2-minute cancel window before scaling `PREPARING → OUT_FOR_DELIVERY → DELIVERED`.

## ADR Index

See [docs/DECISIONS.md](docs/DECISIONS.md):
- ADR-001: Central code-level policy engine
- ADR-002: Confirmation ID scope & honest threat model
- ADR-003: Budget & high-value semantics (integer paise)
- ADR-004: Allergen fail-closed + word-boundary scanning
- ADR-005: Delivery ETA formula & `Clock` abstraction
- ADR-006: Stateless Streamable HTTP MCP & timestamp-derived simulator
- ADR-007: Cross-user isolation returns 404 (not 403)
- ADR-008: Prompt-injection defense (neutral placeholder + all surfaces)
- ADR-009: Ask vs act rule (Genie agent)
- ADR-010: Independent eval verifier
