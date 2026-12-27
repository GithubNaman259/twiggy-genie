/**
 * @module scripts/update-eval-readme
 * @requirement M6
 * @why  Generates the README eval results table strictly from evals/results/latest.json
 *       between <!-- EVAL_RESULTS_START --> and <!-- EVAL_RESULTS_END --> markers so
 *       published numbers are never hand-typed.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RESULTS_PATH = path.resolve(__dirname, "../evals/results/latest.json");
const README_PATH = path.resolve(__dirname, "../README.md");

const START = "<!-- EVAL_RESULTS_START -->";
const END = "<!-- EVAL_RESULTS_END -->";

if (!fs.existsSync(RESULTS_PATH)) {
  console.error("No evals/results/latest.json found. Run `npm run eval` first.");
  process.exit(1);
}

const report = JSON.parse(fs.readFileSync(RESULTS_PATH, "utf8"));
const rates = report.runs.map((r) => r.successRate);
const meanRate = (rates.reduce((a, b) => a + b, 0) / rates.length).toFixed(1);
const minRate = Math.min(...rates).toFixed(1);
const maxRate = Math.max(...rates).toFixed(1);
const totalViolations = report.runs.reduce((s, r) => s + r.constraintViolations, 0);
const avgTools = (
  report.runs.reduce((s, r) => s + r.avgToolCalls, 0) / report.runs.length
).toFixed(2);
const avgP50 = Math.round(
  report.runs.reduce((s, r) => s + r.p50LatencyMs, 0) / report.runs.length,
);
const avgP95 = Math.round(
  report.runs.reduce((s, r) => s + r.p95LatencyMs, 0) / report.runs.length,
);
const avgCost = (
  report.runs.reduce((s, r) => s + (r.totalNotionalCostUsd ?? 0), 0) / report.runs.length
).toFixed(4);

const successLabel =
  report.repeats > 1 ? `**${meanRate}%** (${minRate}%–${maxRate}%)` : `**${meanRate}%** (single run)`;

const block = [
  START,
  `Model: \`${report.model}\` · Intents: **${report.intentCount}** · Repeats: **${report.repeats}** · Generated: \`${report.generatedAt}\``,
  "",
  "| Metric | Result |",
  "|---|---|",
  `| Task success rate | ${successLabel} |`,
  `| Constraint violations | **${totalViolations}** |`,
  `| Avg tool calls / intent | ${avgTools} |`,
  `| Latency (p50 / p95) | ${avgP50} ms / ${avgP95} ms |`,
  `| Notional cost / run (actual \$0 free tier) | \$${avgCost} |`,
  END,
].join("\n");

const readme = fs.readFileSync(README_PATH, "utf8");
const startIdx = readme.indexOf(START);
const endIdx = readme.indexOf(END);
if (startIdx < 0 || endIdx < 0 || endIdx < startIdx) {
  console.error("README markers not found.");
  process.exit(1);
}

const next = readme.slice(0, startIdx) + block + readme.slice(endIdx + END.length);
fs.writeFileSync(README_PATH, next);
console.log("Updated README.md eval results table from evals/results/latest.json.");
