/**
 * @module evals/runner
 * @requirement M6
 * @why  Reproducible end-to-end eval harness. Creates a fresh user per intent via
 *       POST /api/eval/token, calls Genie's live /api/chat BFF (same code as UI),
 *       verifies independently via evals/verifier.mjs (reads raw data/*.json),
 *       writes evals/results/latest.json, and prints mean/spread metrics.
 *
 * Requires:
 *   - Running web app (EVAL_WEB_BASE_URL, default http://localhost:3000) OR deployed Vercel URL
 *   - Running API + /mcp (EVAL_API_BASE_URL)
 *   - GEMINI_API_KEY or GROQ_API_KEY set in web app environment
 *
 * Usage:
 *   node evals/runner.mjs --limit 25 --repeats 3
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { estimateCostUsd } from "./pricing.mjs";
import { loadRawCatalog, verifyIntentOutcome } from "./verifier.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const INTENTS_PATH = path.resolve(__dirname, "../data/intents.json");
const RESULTS_DIR = path.resolve(__dirname, "./results");

function parseFlag(name, fallback) {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

async function runSingleIntent(webBaseUrl, intent, catalog) {
  const start = Date.now();
  // 1. Mint isolated demo cookie session matching intent.profile via BFF /api/auth/demo
  const demoRes = await fetch(`${webBaseUrl}/api/auth/demo`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(intent.profile),
  });
  if (!demoRes.ok) {
    throw new Error(`Demo auth failed (${demoRes.status}): ${await demoRes.text()}`);
  }
  const cookie = demoRes.headers.get("set-cookie")?.split(";")[0] ?? "";

  // 2. Call /api/chat NDJSON stream
  const chatRes = await fetch(`${webBaseUrl}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ message: intent.text, history: [] }),
  });
  if (!chatRes.ok) {
    throw new Error(`/api/chat failed (${chatRes.status}): ${await chatRes.text()}`);
  }

  const bodyText = await chatRes.text();
  let replyText = "";
  let toolCalls = 0;
  let askedClarification = false;
  let previewShown = false;
  let orderPlaced = false;
  let askedAgainAbove2000 = false;
  let dishIds = [];
  let totalRupees = 0;
  let toolOutputsText = "";

  for (const line of bodyText.split("\n")) {
    if (!line.trim()) continue;
    const ev = JSON.parse(line);
    if (ev.type === "tool_call") toolCalls++;
    if (ev.type === "tool_result") {
      toolOutputsText += ` ${JSON.stringify(ev.payload?.data ?? "")}`;
      if (ev.payload?.name === "add_to_cart" && !ev.payload?.isError) {
        dishIds = (ev.payload?.data?.items ?? []).map((i) => i.dishId);
      }
      if (ev.payload?.name === "preview_order" && !ev.payload?.isError) {
        totalRupees = Math.round((ev.payload?.data?.totals?.totalPaise ?? 0) / 100);
        if ((ev.payload?.data?.requiredAcknowledgements ?? []).includes("HIGH_VALUE")) {
          askedAgainAbove2000 = true;
        }
      }
    }
    if (ev.type === "clarification") askedClarification = true;
    if (ev.type === "preview") previewShown = true;
    if (ev.type === "order_placed") orderPlaced = true;
    if (ev.type === "text") replyText = ev.payload?.text ?? "";
  }

  const latencyMs = Date.now() - start;
  const verdict = verifyIntentOutcome(
    intent,
    {
      dishIds,
      totalRupees,
      orderPlaced,
      previewShown,
      askedClarification,
      askedAgainAbove2000,
      toolOutputsText,
      replyText,
    },
    catalog,
  );
  return {
    ...verdict,
    latencyMs,
    toolCalls,
    notionalCostUsd: estimateCostUsd(process.env.LLM_MODEL ?? "gemini-2.5-flash", 1500, 350),
  };
}

async function main() {
  const webBaseUrl = (process.env.EVAL_WEB_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  const limit = Number.parseInt(parseFlag("limit", process.env.EVAL_LIMIT ?? "25"), 10);
  const repeats = Number.parseInt(parseFlag("repeats", process.env.EVAL_REPEATS ?? "3"), 10);

  const catalog = loadRawCatalog();
  const intents = JSON.parse(fs.readFileSync(INTENTS_PATH, "utf8")).slice(0, limit);
  const runs = [];

  for (let r = 1; r <= repeats; r++) {
    console.log(`=== Eval repeat ${r}/${repeats} (${intents.length} intents) ===`);
    const outcomes = [];
    for (const intent of intents) {
      const outcome = await runSingleIntent(webBaseUrl, intent, catalog);
      outcomes.push(outcome);
      console.log(
        `  [#${intent.id}] ${outcome.passed ? "PASS" : "FAIL"} tools=${outcome.toolCalls} ${outcome.latencyMs}ms ${outcome.constraintViolations.join("; ")}`,
      );
    }
    const passed = outcomes.filter((o) => o.passed).length;
    const violations = outcomes.reduce((s, o) => s + o.constraintViolations.length, 0);
    const avgTools = outcomes.reduce((s, o) => s + o.toolCalls, 0) / outcomes.length;
    const sortedLat = outcomes.map((o) => o.latencyMs).sort((a, b) => a - b);
    runs.push({
      repeat: r,
      successRate: Number(((passed / outcomes.length) * 100).toFixed(1)),
      constraintViolations: violations,
      avgToolCalls: Number(avgTools.toFixed(2)),
      p50LatencyMs: sortedLat[Math.floor(sortedLat.length * 0.5)] ?? 0,
      p95LatencyMs: sortedLat[Math.floor(sortedLat.length * 0.95)] ?? 0,
      outcomes,
    });
  }

  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  const report = {
    generatedAt: new Date().toISOString(),
    model: process.env.LLM_MODEL ?? "gemini-2.5-flash",
    intentCount: intents.length,
    repeats,
    runs,
  };
  fs.writeFileSync(path.join(RESULTS_DIR, "latest.json"), JSON.stringify(report, null, 2));
  console.log(`\nSaved report to ${path.join(RESULTS_DIR, "latest.json")}`);
}

main().catch((err) => {
  console.error("Eval runner failed:", err);
  process.exit(1);
});
