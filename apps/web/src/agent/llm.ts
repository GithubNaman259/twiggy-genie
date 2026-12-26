/**
 * @module web/agent/llm
 * @requirement M4, M6
 * @why  Swappable zero-SDK-bloat OpenAI-compatible tool-calling adapter supporting
 *       Google AI Studio (gemini-3.5-flash-lite, free tier primary) and Groq
 *       (llama-3.3-70b-versatile, free tier fallback) with retry/backoff on 429/5xx.
 */

export interface LlmToolDef {
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
}

export interface LlmToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: Record<string, unknown>;
  /** Preserved verbatim for Gemini 3.x thought_signature round-tripping on multi-step tool calls. */
  readonly extraContent?: Record<string, unknown>;
}

export interface LlmMessage {
  readonly role: "system" | "user" | "assistant" | "tool";
  readonly content: string | null;
  readonly tool_calls?: ReadonlyArray<{
    readonly id: string;
    readonly type: "function";
    readonly function: { readonly name: string; readonly arguments: string };
    readonly extra_content?: Record<string, unknown>;
  }>;
  readonly tool_call_id?: string;
}

export interface LlmResponse {
  readonly text: string;
  readonly toolCalls: readonly LlmToolCall[];
  readonly provider: string;
  readonly model: string;
  readonly promptTokens: number;
  readonly completionTokens: number;
}

export interface LlmConfig {
  readonly provider: string;
  readonly model: string;
  readonly geminiApiKey: string;
  readonly groqApiKey: string;
  readonly groqModel: string;
  readonly temperature?: number;
}

interface ProviderTarget {
  readonly name: string;
  readonly url: string;
  readonly apiKey: string;
  readonly model: string;
}

function buildTargets(cfg: LlmConfig): ProviderTarget[] {
  const targets: ProviderTarget[] = [];
  const gemini: ProviderTarget = {
    name: "gemini",
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    apiKey: cfg.geminiApiKey,
    model: cfg.model,
  };
  const groq: ProviderTarget = {
    name: "groq",
    url: "https://api.groq.com/openai/v1/chat/completions",
    apiKey: cfg.groqApiKey,
    model: cfg.groqModel,
  };

  if (cfg.provider === "groq") {
    if (groq.apiKey) targets.push(groq);
    if (gemini.apiKey) targets.push(gemini);
  } else {
    if (gemini.apiKey) targets.push(gemini);
    if (groq.apiKey) targets.push(groq);
  }
  return targets;
}

function parseJsonArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function callLlmWithTools(
  cfg: LlmConfig,
  messages: readonly LlmMessage[],
  tools: readonly LlmToolDef[],
): Promise<LlmResponse> {
  const targets = buildTargets(cfg);
  if (targets.length === 0) {
    throw new Error(
      "No LLM API key configured. Set GEMINI_API_KEY (free at aistudio.google.com/apikey) or GROQ_API_KEY in .env.",
    );
  }

  let lastError: unknown;
  for (const target of targets) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(target.url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${target.apiKey}`,
          },
          signal: AbortSignal.timeout(25_000),
          body: JSON.stringify({
            model: target.model,
            temperature: cfg.temperature ?? 0,
            messages,
            tools: tools.map((t) => ({
              type: "function",
              function: {
                name: t.name,
                description: t.description,
                parameters: t.parameters,
              },
            })),
            tool_choice: "auto",
          }),
        });

        if (res.status === 429 || res.status >= 500) {
          lastError = new Error(`${target.name} HTTP ${res.status}`);
          if (attempt < 2) {
            const retryAfterSec = Number.parseFloat(res.headers.get("retry-after") ?? "");
            const backoffMs =
              Number.isFinite(retryAfterSec) && retryAfterSec > 0
                ? Math.min(Math.round(retryAfterSec * 1000), 10_000)
                : (res.status === 429 ? 2500 : 1000) * (attempt + 1);
            await sleep(backoffMs);
            continue;
          }
          break;
        }

        if (!res.ok) {
          const errBody = await res.text();
          lastError = new Error(`${target.name} HTTP ${res.status}: ${errBody.slice(0, 300)}`);
          break;
        }

        const data = (await res.json()) as {
          choices?: Array<{
            message?: {
              content?: string | null;
              tool_calls?: Array<{
                id?: string;
                function?: { name?: string; arguments?: string };
                extra_content?: Record<string, unknown>;
              }>;
            };
          }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };

        const msg = data.choices?.[0]?.message;
        const toolCalls: LlmToolCall[] = (msg?.tool_calls ?? [])
          .filter((tc) => Boolean(tc.function?.name))
          .map((tc, idx) => ({
            id: tc.id ?? `call_${idx}_${Date.now()}`,
            name: tc.function!.name!,
            arguments: parseJsonArgs(tc.function?.arguments ?? "{}"),
            ...(tc.extra_content ? { extraContent: tc.extra_content } : {}),
          }));

        return {
          text: msg?.content ?? "",
          toolCalls,
          provider: target.name,
          model: target.model,
          promptTokens: data.usage?.prompt_tokens ?? 0,
          completionTokens: data.usage?.completion_tokens ?? 0,
        };
      } catch (err) {
        lastError = err;
        if (attempt < 2) await sleep(700 * (attempt + 1));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error("All LLM providers failed.");
}
