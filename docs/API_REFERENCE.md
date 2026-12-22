# Twiggy Commerce API Reference

Base URL (local): `http://localhost:4000`
Auth: `Authorization: Bearer tw_...` (opaque token from `/api/auth/login`, `/api/auth/signup`, or `POST /api/eval/token`; SHA-256 hashed at rest).

All monetary values in responses are **integer paise** (`100 paise = ₹1`). All request price/budget inputs (`max_price`, `budget`) are in **rupees**. Cross-user resource access always returns **`404 NOT_FOUND`**.

## Error Format

```json
{
  "error": {
    "code": "RESTAURANT_CLOSED",
    "message": "Spice Route is currently closed.",
    "hint": "Search for open restaurants instead (open_now=true).",
    "retryable": false,
    "details": {}
  }
}
```

## Endpoints

### Health & Eval Contract

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/healthz` | Public | Liveness probe (`{ ok: true, service: "twiggy-api", ts }`). Pinged every 5–10 min on Render free tier. |
| `POST` | `/api/eval/token` | Public (120/min/IP) | Required contract. Creates fresh eval user + profile + bearer token. Body: `{ "diet": "veg"\|"jain"\|"eggetarian"\|"nonveg", "allergens": [], "city": "Bengaluru", "budget": 500 }`. Returns `{ "token": "tw_..." }`. Invalid diet/city returns `400` listing valid values. |

### Auth & Profile (`M1`)

| Method | Path | Auth | Body / Response |
|---|---|---|---|
| `POST` | `/api/auth/signup` | Public | Body: `{ email, password (min 8), diet?, allergens?, budget?, city?, addressLine?, lat?, lng? }` → `201 { token, userId, profile }` |
| `POST` | `/api/auth/login` | Public | Body: `{ email, password }` → `200 { token, userId, profile }` |
| `POST` | `/api/auth/logout` | Bearer | Revokes current token → `200 { ok: true }` |
| `GET` | `/api/profile` | Bearer | Returns `{ userId, email, isEval, profile }` |
| `PUT` | `/api/profile` | Bearer | Partial update of `diet`, `allergens`, `budget` (rupees or `null`), `city`, `addressLine`, `lat`, `lng` → `200 { profile }` |

### Catalog (`M2`, `M5`)

| Method | Path | Auth | Query Params & Notes |
|---|---|---|---|
| `GET` | `/api/restaurants` | Bearer | `query`, `cuisine`, `veg_only` (`true`\|`false`), `max_price` (dish INR), `min_rating`, `max_eta_minutes`, `spice_min` (`0..5`), `spice_max` (`0..5`), `open_now` (default `true`), `avoid_allergens` (comma-separated, additive to profile), `limit` (`1..25`, default `10`), `cursor`. Returns restaurants with `topMatchingDishes` (each carrying `estimatedTotalPaise`). |
| `GET` | `/api/restaurants/:id/menu` | Bearer | Preserves exact dataset IDs (`R001`–`R120`). Params: `veg_only`, `max_price`, `spice_max`, `avoid_allergens`, `hide_unsafe` (default `true`). Returns `{ restaurant, dishes, hiddenUnsafeCount, appliedAllergens }`. Flagged descriptions return `"[Description unavailable]"`. |

### Cart (`M2`, `M5`)

| Method | Path | Auth | Body & Notes |
|---|---|---|---|
| `GET` | `/api/cart` | Bearer | Returns `{ empty, restaurant, items, totals, etaMinutes, prepMinutes, travelMinutes, warnings, requiredAcks, sessionAvoidAllergens }`. |
| `POST` | `/api/cart/items` | Bearer | Body: `{ dish_id, mode?: "add"\|"set"\|"remove", quantity?: 1..50, notes?, avoid_allergens?, replace_cart?: false }`. Policy checks run before radius check. Single-restaurant mismatch returns `409 CART_RESTAURANT_MISMATCH` unless `replace_cart: true`. Notes are sanitized for prompt injection. `avoid_allergens` persists additively on the cart. |
| `DELETE` | `/api/cart` | Bearer | Clears the user's active cart → `200 { ok: true }`. |

### Orders & Live Tracking (`M2`, `M3`, `M5`, `G3`)

| Method | Path | Auth | Body / Notes |
|---|---|---|---|
| `POST` | `/api/orders/preview` | Bearer | Optional body: `{ avoid_allergens? }`. Re-runs policy, detects live price drift (`priceChangedItems`), persists `order_previews` (TTL 300s), returns `{ confirmationId, restaurantId, restaurantName, items, totals, etaMinutes, address, warnings, requiredAcknowledgements, priceChangedItems, expiresAt }`. |
| `POST` | `/api/orders` | Bearer | Body: `{ confirmation_id, acknowledged?: ["OVER_BUDGET","HIGH_VALUE"], avoid_allergens? }`. Runs ADR-002 checks (ownership → **idempotent replay before expiry/hash** → expiry → `cart_hash` → acks → TOCTOU policy → atomic consume + insert + clear cart). Returns `201` on create, `200` with `idempotentReplay: true` on replay. |
| `GET` | `/api/orders` | Bearer | Lists current user's orders with timestamp-derived statuses. |
| `GET` | `/api/orders/:id` | Bearer | Returns derived status, timeline, ETA remaining, items, totals (`404` for cross-user). Lazily persists `order_events`. |
| `POST` | `/api/orders/:id/cancel` | Bearer | Allowed in `PLACED` / `ACCEPTED` only (`CANNOT_CANCEL` later); double-cancel is idempotent; `404` for cross-user. |
| `GET` | `/api/orders/:id/stream` | Bearer | SSE (`text/event-stream`) emitting `event: order_status` every 2s until `DELIVERED` or `CANCELLED` (`404` for cross-user). |

## Required Auth Header on `401`

Missing or invalid bearer tokens return `401` with:
```http
WWW-Authenticate: Bearer realm="twiggy-genie"
```
*(No `resource_metadata` is advertised until an OAuth metadata endpoint exists.)*
