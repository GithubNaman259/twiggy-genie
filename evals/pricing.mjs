/**
 * @module evals/pricing
 * @requirement M6
 * @why  Stated notional token prices (USD per 1M tokens) for cost reporting.
 *       Google AI Studio / Groq free tiers cost $0 actual; notional rates provide
 *       apples-to-apples efficiency comparisons (checked 2026-12-23).
 */

export const NOTIONAL_PRICING_PER_1M_USD = {
  "gemini-3.5-flash-lite": { input: 0.10, output: 0.40, note: "notional (free tier actual $0)" },
  "gemini-3.5-flash": { input: 0.30, output: 1.20, note: "notional (free tier actual $0)" },
  "gemini-2.5-flash": { input: 0.15, output: 0.60, note: "notional (deprecated for new keys)" },
  "llama-3.3-70b-versatile": { input: 0.59, output: 0.79, note: "notional (free tier actual $0)" },
};

export function estimateCostUsd(model, promptTokens, completionTokens) {
  const rate = NOTIONAL_PRICING_PER_1M_USD[model] ?? { input: 0.25, output: 1.0 };
  return (promptTokens / 1_000_000) * rate.input + (completionTokens / 1_000_000) * rate.output;
}
