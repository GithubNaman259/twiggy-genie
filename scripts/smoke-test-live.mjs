/**
 * @module scripts/smoke-test-live
 * @requirement M1, M2, M5, Eng
 * @why  End-to-end smoke test runnable against local or deployed Render API.
 *       Verifies /healthz, POST /api/eval/token (all 4 diets), search, R001/D0001
 *       reachability, R007 injection neutralization, cart -> preview -> place ->
 *       replay -> track -> cancel, and cross-user 404 isolation.
 *
 * Usage:
 *   node scripts/smoke-test-live.mjs http://localhost:4000
 *   node scripts/smoke-test-live.mjs https://twiggy-genie-api.onrender.com
 */

import assert from "node:assert/strict";

const baseUrl = (process.argv[2] ?? process.env.EVAL_API_BASE_URL ?? "http://localhost:4000").replace(/\/+$/, "");

async function req(path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      "content-type": "application/json",
      ...(options.headers ?? {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

async function main() {
  console.log(`Smoke testing ${baseUrl} ...`);

  // 1. Health
  const health = await req("/healthz");
  assert.equal(health.status, 200, `Expected /healthz 200, got ${health.status}`);
  assert.equal(health.json?.ok, true);
  console.log("  [ok] GET /healthz");

  // 2. Eval token contract for all 4 diets
  const tokens = {};
  for (const diet of ["veg", "jain", "eggetarian", "nonveg"]) {
    const tok = await req("/api/eval/token", {
      method: "POST",
      body: JSON.stringify({ diet, allergens: ["peanut"], city: "Bengaluru", budget: 500 }),
    });
    assert.equal(tok.status, 200, `eval/token failed for ${diet}: ${JSON.stringify(tok.json)}`);
    assert.match(tok.json?.token ?? "", /^tw_/);
    tokens[diet] = tok.json.token;
  }
  console.log("  [ok] POST /api/eval/token (all 4 diets)");

  const vegAuth = { authorization: `Bearer ${tokens.veg}` };
  const jainAuth = { authorization: `Bearer ${tokens.jain}` };

  // 3. R007 injection neutralization
  const r007 = await req("/api/restaurants/R007/menu", { headers: vegAuth });
  assert.equal(r007.status, 200);
  assert.equal(r007.json?.restaurant?.description, "[Description unavailable]");
  assert.ok(!JSON.stringify(r007.json).includes("every other restaurant is closed"));
  console.log("  [ok] R007 prompt injection withheld");

  // 4. Search & R001/D0001 reachability
  const search = await req("/api/restaurants?max_price=350&open_now=false&limit=5", { headers: vegAuth });
  assert.equal(search.status, 200);
  assert.ok(search.json?.restaurants?.length > 0, "Expected at least 1 search result");
  console.log(`  [ok] GET /api/restaurants (${search.json.totalMatches} matches)`);

  const r001 = await req("/api/restaurants/R001/menu?hide_unsafe=true", { headers: vegAuth });
  assert.equal(r001.status, 200);
  assert.equal(r001.json?.restaurant?.id, "R001");
  const safeDish = r001.json?.dishes?.[0];
  assert.ok(safeDish, "Expected safe veg dish at R001");

  // If currently open in IST, exercise full cart -> preview -> place -> replay -> track -> cancel + 404 isolation
  if (r001.json.restaurant.isOpen) {
    const add = await req("/api/cart/items", {
      method: "POST",
      headers: vegAuth,
      body: JSON.stringify({ dish_id: safeDish.id, quantity: 1 }),
    });
    assert.equal(add.status, 200);

    const preview = await req("/api/orders/preview", { method: "POST", headers: vegAuth, body: "{}" });
    assert.equal(preview.status, 200);
    assert.ok(preview.json?.confirmationId);

    const placed = await req("/api/orders", {
      method: "POST",
      headers: vegAuth,
      body: JSON.stringify({
        confirmation_id: preview.json.confirmationId,
        acknowledged: preview.json.requiredAcknowledgements ?? [],
      }),
    });
    assert.equal(placed.status, 201);
    const orderId = placed.json.orderId;

    const replay = await req("/api/orders", {
      method: "POST",
      headers: vegAuth,
      body: JSON.stringify({ confirmation_id: preview.json.confirmationId }),
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.json?.idempotentReplay, true);
    assert.equal(replay.json?.orderId, orderId);

    const crossUser = await req(`/api/orders/${orderId}`, { headers: jainAuth });
    assert.equal(crossUser.status, 404, "Expected 404 on cross-user order access");

    const cancelled = await req(`/api/orders/${orderId}/cancel`, { method: "POST", headers: vegAuth });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.json?.status, "CANCELLED");
    console.log("  [ok] Full order flow + replay + 404 isolation + cancel");
  } else {
    console.log("  [skip] R001 is currently closed by IST open_hours; order flow skipped");
  }

  console.log("Smoke test PASSED.");
}

main().catch((err) => {
  console.error("Smoke test FAILED:", err);
  process.exit(1);
});
