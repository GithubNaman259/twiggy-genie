import { NextResponse } from "next/server";
import { apiFetch, assertSameOrigin } from "@/lib/auth";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!assertSameOrigin(req)) {
    return NextResponse.json({ error: { message: "Cross-origin request blocked." } }, { status: 403 });
  }
  const { id } = await context.params;
  const { status, data } = await apiFetch(`/api/orders/${encodeURIComponent(id)}/cancel`, {
    method: "POST",
  });
  return NextResponse.json(data, { status });
}
