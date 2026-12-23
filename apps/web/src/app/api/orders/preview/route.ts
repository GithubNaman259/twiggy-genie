import { NextResponse } from "next/server";
import { apiFetch, assertSameOrigin } from "@/lib/auth";

export async function POST(req: Request) {
  if (!assertSameOrigin(req)) {
    return NextResponse.json({ error: { message: "Cross-origin request blocked." } }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  const { status, data } = await apiFetch("/api/orders/preview", {
    method: "POST",
    body: JSON.stringify(body),
  });
  return NextResponse.json(data, { status });
}
