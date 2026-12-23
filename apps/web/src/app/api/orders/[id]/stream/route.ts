import { getSessionToken } from "@/lib/auth";
import { getWebConfig } from "@/lib/env";

export const maxDuration = 60;

/**
 * Proxies SSE live order tracking from apps/api so the browser never holds the bearer token.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const token = await getSessionToken();
  if (!token) {
    return new Response("Unauthorized", { status: 401 });
  }
  const { id } = await context.params;
  const config = getWebConfig();
  const upstream = await fetch(
    `${config.apiBaseUrl}/api/orders/${encodeURIComponent(id)}/stream`,
    {
      headers: {
        authorization: `Bearer ${token}`,
        accept: "text/event-stream",
      },
      signal: req.signal,
      cache: "no-store",
    },
  );
  if (!upstream.ok || !upstream.body) {
    return new Response(await upstream.text(), { status: upstream.status });
  }
  return new Response(upstream.body, {
    status: 200,
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    },
  });
}
