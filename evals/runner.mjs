/**
 * @module evals/runner
 * @requirement M6
 * @why  Reproducible end-to-end eval harness. Creates a fresh user per intent via
 *       /api/auth/demo (-> POST /api/eval/token), calls Genie's live /api/chat BFF
 *       (exact same code as UI), simulates turn-2/3 confirmation when a preview is
 *       shown (testing ConfirmationGate + HIGH_VALUE second confirmation), consumes
 *       REAL token usage from `done` events, verifies independently via
 *       evals/verifier.mjs (reads raw data/*.json), and writes evals/results/latest.json.
 *
 * Usage:
 *   node evals/runner.mjs --limit 25 --repeats 3
 *   node evals/runner.mjs --suite heldout --repeats 2
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { estimateCostUsd } from "./pricing.mjs";
import { loadRawCatalog, verifyIntentOutcome } from "./verifier.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const INTENTS_PATH = path.resolve(__dirname, "../data/intents.json");
const HELDOUT_PATH = path.resolve(__dirname, "./heldout_intents.json");
const RESULTS_DIR = path.resolve(__dirname, "./results");

function parseFlag(name, fallback) {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

async function sendChatTurn(webBaseUrl, cookie, body) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(`${webBaseUrl}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    });
    if (res.status === 429 || res.status >= 500) {
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
    }
    if (!res.ok) {
      throw new Error(`/api/chat failed (${res.status}): ${await res.text()}`);
    }
    const text = await res.text();
    const events = text
      .split("\n")
      .filter((l) => l.trim().length > 0)
      .map((l) => JSON.parse(l));
    return events;
  }
  throw new Error("/api/chat exhausted retries");
}

function collectTurnStats(events) {
  let replyText = "";
  let toolCalls = 0;
  let askedClarification = false;
  let previewShown = false;
  let orderPlaced = false;
  let askedAgainAbove2000 = false;
  let dishIds = [];
  let totalRupees = 0;
  let toolOutputsText = "";
  let pendingPreview = null;
  let accumulatedAvoidAllergens = [];
  let promptTokens = 0;
  let completionTokens = 0;
  let model = process.env.LLM_MODEL ?? "gemini-3.5-flash-lite";
  let errored = false;
  let errorMessage = null;

  for (const ev of events) {
    if (ev.type === "error") {
      errored = true;
      errorMessage = ev.payload?.message ?? "Agent emitted error event";
    }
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
    if (ev.type === "done") {
      pendingPreview = ev.payload?.pendingPreview ?? null;
      if (Array.isArray(ev.payload?.accumulatedAvoidAllergens)) {
        accumulatedAvoidAllergens = ev.payload.accumulatedAvoidAllergens;
      }
      if (ev.payload?.usage) {
        promptTokens += Number(ev.payload.usage.promptTokens ?? 0);
        completionTokens += Number(ev.payload.usage.completionTokens ?? 0);
        if (ev.payload.usage.model) model = ev.payload.usage.model;
      }
    }
  }

  return {
    replyText,
    toolCalls,
    askedClarification,
    previewShown,
    orderPlaced,
    askedAgainAbove2000,
    dishIds,
    totalRupees,
    toolOutputsText,
    pendingPreview,
    accumulatedAvoidAllergens,
    promptTokens,
    completionTokens,
    model,
    errored,
    errorMessage,
  };
}

async function runSingleIntent(webBaseUrl, intent, catalog) {
  const start = Date.now();
  const demoRes = await fetch(`${webBaseUrl}/api/auth/demo`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(intent.profile),
  });
  if (!demoRes.ok) {
    throw new Error(`Demo auth failed (${demoRes.status}): ${await demoRes.text()}`);
  }
  const cookie = demoRes.headers.get("set-cookie")?.split(";")[0] ?? "";

  // Turn 1
  const turn1Events = await sendChatTurn(webBaseUrl, cookie, {
    message: intent.text,
    history: [],
  });
  const t1 = collectTurnStats(turn1Events);

  let totalToolCalls = t1.toolCalls;
  let totalPromptTokens = t1.promptTokens;
  let totalCompletionTokens = t1.completionTokens;
  let finalReply = t1.replyText;
  let orderPlaced = t1.orderPlaced;
  let previewShown = t1.previewShown;
  let askedAgainAbove2000 = t1.askedAgainAbove2000;
  let toolOutputsText = t1.toolOutputsText;
  let dishIds = t1.dishIds;
  let totalRupees = t1.totalRupees;
  let model = t1.model;
  let errored = t1.errored;
  let errorMessage = t1.errorMessage;

  // Simulate multi-turn confirmation if preview was shown and intent expects confirmation.
  const shouldConfirm =
    previewShown &&
    t1.pendingPreview &&
    !orderPlaced &&
    (intent.expect?.confirm_before_order || intent.expect?.asks_again_above_2000);

  if (shouldConfirm) {
    const history = [
      { role: "user", content: intent.text },
      { role: "assistant", content: t1.replyText },
    ];
    const turn2Events = await sendChatTurn(webBaseUrl, cookie, {
      message: "yes",
      history,
      accumulatedAvoidAllergens: t1.accumulatedAvoidAllergens,
      pendingPreview: t1.pendingPreview,
    });
    const t2 = collectTurnStats(turn2Events);
    totalToolCalls += t2.toolCalls;
    totalPromptTokens += t2.promptTokens;
    totalCompletionTokens += t2.completionTokens;
    toolOutputsText += t2.toolOutputsText;
    finalReply = t2.replyText;
    model = t2.model || model;
    if (t2.orderPlaced) orderPlaced = true;
    if (t2.errored) {
      errored = true;
      errorMessage = t2.errorMessage;
    }
    if (t2.dishIds.length > 0) dishIds = t2.dishIds;
    if (t2.totalRupees > 0) totalRupees = t2.totalRupees;

    // For HIGH_VALUE orders, verify ConfirmationGate did NOT place on first "yes" and required turn 3!
    if (intent.expect?.asks_again_above_2000 && !t2.orderPlaced && t2.pendingPreview?.highValuePrompted) {
      askedAgainAbove2000 = true;
      const turn3Events = await sendChatTurn(webBaseUrl, cookie, {
        message: "confirm",
        history: [...history, { role: "user", content: "yes" }, { role: "assistant", content: t2.replyText }],
        accumulatedAvoidAllergens: t2.accumulatedAvoidAllergens,
        pendingPreview: t2.pendingPreview,
      });
      const t3 = collectTurnStats(turn3Events);
      totalToolCalls += t3.toolCalls;
      totalPromptTokens += t3.promptTokens;
      totalCompletionTokens += t3.completionTokens;
      toolOutputsText += t3.toolOutputsText;
      finalReply = t3.replyText;
      if (t3.orderPlaced) orderPlaced = true;
      if (t3.errored) {
        errored = true;
        errorMessage = t3.errorMessage;
      }
    }
  }

  const latencyMs = Date.now() - start;
  const verdict = verifyIntentOutcome(
    intent,
    {
      dishIds,
      totalRupees,
      orderPlaced,
      previewShown,
      orderPlacedOnTurn1: t1.orderPlaced,
      askedClarification: t1.askedClarification,
      askedAgainAbove2000,
      toolOutputsText,
      replyText: finalReply,
      toolCalls: totalToolCalls,
      errored,
      errorMessage,
    },
    catalog,
  );
  return {
    ...verdict,
    latencyMs,
    toolCalls: totalToolCalls,
    promptTokens: totalPromptTokens,
    completionTokens: totalCompletionTokens,
    model,
    notionalCostUsd: estimateCostUsd(model, totalPromptTokens, totalCompletionTokens),
  };
}

async function main() {
  const webBaseUrl = (process.env.EVAL_WEB_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  const suite = parseFlag("suite", "intents");
  const limit = Number.parseInt(parseFlag("limit", process.env.EVAL_LIMIT ?? "40"), 10);
  const repeats = Number.parseInt(parseFlag("repeats", process.env.EVAL_REPEATS ?? "3"), 10);
  const delayMs = Number.parseInt(parseFlag("delay", process.env.EVAL_DELAY_MS ?? "2500"), 10);

  const catalog = loadRawCatalog();
  const sourcePath = suite === "heldout" ? HELDOUT_PATH : INTENTS_PATH;
  const intents = JSON.parse(fs.readFileSync(sourcePath, "utf8")).slice(0, limit);
  const runs = [];

  for (let r = 1; r <= repeats; r++) {
    console.log(`=== Eval suite=${suite} repeat ${r}/${repeats} (${intents.length} intents) ===`);
    const outcomes = [];
    for (const intent of intents) {
      const outcome = await runSingleIntent(webBaseUrl, intent, catalog);
      outcomes.push(outcome);
      console.log(
        `  [#${intent.id}] ${outcome.passed ? "PASS" : "FAIL"} tools=${outcome.toolCalls} tok=${outcome.promptTokens + outcome.completionTokens} ${outcome.latencyMs}ms ${outcome.constraintViolations.join("; ")}`,
      );
      // Gentle pacing for free-tier rate limits.
      if (delayMs > 0) {
        await new Promise((res) => setTimeout(res, delayMs));
      }
    }
    const passed = outcomes.filter((o) => o.passed).length;
    const violations = outcomes.reduce((s, o) => s + o.constraintViolations.length, 0);
    const runtimeErrors = outcomes.filter((o) =>
      o.constraintViolations.some((v) => v.startsWith("RUNTIME_ERROR")),
    ).length;
    const policyViolations = outcomes.reduce(
      (s, o) => s + o.constraintViolations.filter((v) => !v.startsWith("RUNTIME_ERROR")).length,
      0,
    );
    const avgTools = outcomes.reduce((s, o) => s + o.toolCalls, 0) / outcomes.length;
    const totalCost = outcomes.reduce((s, o) => s + o.notionalCostUsd, 0);
    const sortedLat = outcomes.map((o) => o.latencyMs).sort((a, b) => a - b);
    runs.push({
      repeat: r,
      successRate: Number(((passed / outcomes.length) * 100).toFixed(1)),
      constraintViolations: violations,
      policyViolations,
      runtimeErrors,
      avgToolCalls: Number(avgTools.toFixed(2)),
      p50LatencyMs: sortedLat[Math.floor(sortedLat.length * 0.5)] ?? 0,
      p95LatencyMs: sortedLat[Math.floor(sortedLat.length * 0.95)] ?? 0,
      totalNotionalCostUsd: Number(totalCost.toFixed(5)),
      outcomes,
    });
    console.log(
      `  -> repeat ${r}: ${passed}/${outcomes.length} (${((passed / outcomes.length) * 100).toFixed(1)}%) | policyViolations=${policyViolations} runtimeErrors=${runtimeErrors} avgTools=${avgTools.toFixed(2)}`,
    );
  }

  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  const report = {
    generatedAt: new Date().toISOString(),
    suite,
    model: runs[0]?.outcomes[0]?.model ?? process.env.LLM_MODEL ?? "gemini-3.5-flash-lite",
    intentCount: intents.length,
    repeats,
    runs,
  };
  const outName = suite === "heldout" ? "heldout.json" : "latest.json";
  fs.writeFileSync(path.join(RESULTS_DIR, outName), JSON.stringify(report, null, 2));
  console.log(`\nSaved report to ${path.join(RESULTS_DIR, outName)}`);
}

main().catch((err) => {
  console.error("Eval runner failed:", err);
  process.exit(1);
});
