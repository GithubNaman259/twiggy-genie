import { NextResponse } from "next/server";
import { runGenieTurn, type AgentEvent, type TurnHistoryMessage } from "@/agent/runTurn";
import type { ConfirmationAction, PendingPreviewState } from "@/agent/confirmationGate";
import { apiFetch, assertSameOrigin, getSessionToken } from "@/lib/auth";
import { getWebConfig } from "@/lib/env";

export const maxDuration = 60;

interface ChatRequestBody {
  message: string;
  history?: TurnHistoryMessage[];
  accumulatedAvoidAllergens?: string[];
  pendingPreview?: PendingPreviewState | null;
  uiAction?: ConfirmationAction | null;
}

export async function POST(req: Request) {
  if (!assertSameOrigin(req)) {
    return NextResponse.json({ error: { message: "Cross-origin request blocked." } }, { status: 403 });
  }
  const token = await getSessionToken();
  if (!token) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Please sign in or try the demo account first." } },
      { status: 401 },
    );
  }

  const body = (await req.json()) as ChatRequestBody;
  if (!body.message?.trim() && !body.uiAction) {
    return NextResponse.json(
      { error: { code: "INVALID_INPUT", message: "Message is required." } },
      { status: 400 },
    );
  }

  const profileRes = await apiFetch("/api/profile", { token });
  if (profileRes.status !== 200) {
    return NextResponse.json(
      { error: { code: "UNAUTHORIZED", message: "Session expired. Please sign in again." } },
      { status: 401 },
    );
  }

  const profileData = (profileRes.data as {
    profile: {
      city: string;
      diet: string;
      allergens: string[];
      budgetPaise: number | null;
    };
  }).profile;

  const config = getWebConfig();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: AgentEvent) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      try {
        await runGenieTurn({
          mcpUrl: config.mcpUrl,
          bearerToken: token,
          llmConfig: {
            provider: config.llmProvider,
            model: config.llmModel,
            geminiApiKey: config.geminiApiKey,
            groqApiKey: config.groqApiKey,
            groqModel: config.groqModel,
            temperature: 0.2,
          },
          userProfileSummary: profileData,
          history: body.history ?? [],
          userMessage:
            body.message?.trim() ||
            (body.uiAction?.type === "confirm_high_value"
              ? "Confirm high-value order"
              : "Confirm order"),
          accumulatedAvoidAllergens: body.accumulatedAvoidAllergens ?? [],
          pendingPreview: body.pendingPreview ?? null,
          uiAction: body.uiAction ?? null,
          onEvent: send,
        });
      } catch (err) {
        send({
          type: "error",
          payload: {
            message: err instanceof Error ? err.message : "Genie hit an unexpected error.",
          },
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-cache",
    },
  });
}
