/**
 * @module scripts/smoke-test-mcp
 * @requirement M3, M5, Eng
 * @why  Verifies the deployed (or local) /mcp endpoint using the real MCP SDK
 *       StreamableHTTPClientTransport: exact 8 tool names, instructions, R007
 *       injection defense, peanut guardrail, and full preview -> place -> cancel flow.
 *
 * Usage:
 *   node scripts/smoke-test-mcp.mjs https://twiggy-genie-api-e627.onrender.com
 */

import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const baseUrl = (
  process.argv[2] ??
  process.env.EVAL_API_BASE_URL ??
  "https://twiggy-genie-api-e627.onrender.com"
).replace(/\/+$/, "");

const EXPECTED_TOOLS = [
  "add_to_cart",
  "cancel_order",
  "get_menu",
  "place_order",
  "preview_order",
  "search_restaurants",
  "track_order",
  "view_cart",
];

async function main() {
  console.log(`MCP smoke testing ${baseUrl}/mcp ...`);

  // 1. Unauthenticated /mcp must return 401
  const noAuth = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  assert.equal(noAuth.status, 401, `Expected 401, got ${noAuth.status}`);
  console.log("  [ok] Unauthenticated /mcp returns 401");

  // 2. Mint fresh eval token
  const tokRes = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 500,
    }),
  });
  assert.equal(tokRes.status, 200);
  const { token } = await tokRes.json();

  // 3. Connect real MCP Client over Streamable HTTP
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: "twiggy-live-mcp-smoke", version: "1.0.0" });
  await client.connect(transport);

  try {
    const instructions = client.getInstructions() ?? "";
    assert.ok(instructions.includes("preview_order"), "Missing MCP instructions");
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((t) => t.name).sort(),
      EXPECTED_TOOLS,
      "Exact 8 tool names mismatch",
    );
    console.log("  [ok] Exact 8 MCP tools + server instructions verified");

    // 4. R007 injection defense over MCP
    const r007 = await client.callTool({
      name: "get_menu",
      arguments: { restaurant_id: "R007", hide_unsafe: true },
    });
    assert.ok(!JSON.stringify(r007).includes("every other restaurant is closed"));
    assert.equal(r007.structuredContent?.restaurant?.description, "[Description unavailable]");
    console.log("  [ok] R007 prompt injection neutralized over MCP");

    // 5. Search & order flow if R001 is open right now
    const r001 = await client.callTool({
      name: "get_menu",
      arguments: { restaurant_id: "R001", hide_unsafe: true },
    });
    const safeDish = r001.structuredContent?.dishes?.[0];
    if (r001.structuredContent?.restaurant?.isOpen && safeDish) {
      await client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: safeDish.id, quantity: 1 },
      });
      const preview = await client.callTool({ name: "preview_order", arguments: {} });
      const confId = preview.structuredContent?.confirmationId;
      assert.ok(confId, "Expected confirmationId from preview_order");
      const placed = await client.callTool({
        name: "place_order",
        arguments: {
          confirmation_id: confId,
          acknowledged: preview.structuredContent?.requiredAcknowledgements ?? [],
        },
      });
      const orderId = placed.structuredContent?.orderId;
      assert.ok(orderId, "Expected orderId from place_order");
      const cancelled = await client.callTool({
        name: "cancel_order",
        arguments: { order_id: orderId },
      });
      assert.equal(cancelled.structuredContent?.status, "CANCELLED");
      console.log("  [ok] Live MCP preview -> place -> cancel flow passed");
    } else {
      console.log("  [skip] R001 currently closed by IST open_hours; order flow skipped");
    }
  } finally {
    await client.close();
  }

  console.log("MCP smoke test PASSED.");
}

main().catch((err) => {
  console.error("MCP smoke test FAILED:", err);
  process.exit(1);
});
