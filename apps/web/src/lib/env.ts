/**
 * @module web/lib/env
 * @requirement M4, Eng
 * @why  Server-side environment config for the Next.js BFF. API/MCP tokens and LLM
 *       keys never leave the server (never prefixed with NEXT_PUBLIC_).
 */

export function getWebConfig() {
  const apiBaseUrl = (
    process.env["API_INTERNAL_BASE_URL"] ??
    process.env["NEXT_PUBLIC_API_BASE_URL"] ??
    "https://twiggy-genie-api-e627.onrender.com"
  ).replace(/\/+$/, "");

  const mcpUrl = (
    process.env["MCP_SERVER_URL"] ??
    `${apiBaseUrl}/mcp`
  ).replace(/\/+$/, "");

  return {
    apiBaseUrl,
    mcpUrl,
    sessionCookieName: process.env["SESSION_COOKIE_NAME"] ?? "twiggy_session",
    sessionCookieSecure:
      process.env["SESSION_COOKIE_SECURE"] === "true" ||
      process.env["NODE_ENV"] === "production",
    geminiApiKey: process.env["GEMINI_API_KEY"] ?? "",
    groqApiKey: process.env["GROQ_API_KEY"] ?? "",
    llmProvider: (process.env["LLM_PROVIDER"] ?? "gemini").toLowerCase(),
    llmModel: process.env["LLM_MODEL"] ?? "gemini-3.5-flash-lite",
    groqModel: process.env["GROQ_MODEL"] ?? "llama-3.3-70b-versatile",
  };
}
