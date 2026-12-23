import { NextResponse } from "next/server";
import { apiFetch, assertSameOrigin } from "@/lib/auth";

export async function GET() {
  const { status, data } = await apiFetch("/api/cart");
  return NextResponse.json(data, { status });
}

export async function DELETE(req: Request) {
  if (!assertSameOrigin(req)) {
    return NextResponse.json({ error: { message: "Cross-origin request blocked." } }, { status: 403 });
  }
  const { status, data } = await apiFetch("/api/cart", { method: "DELETE" });
  return NextResponse.json(data, { status });
}
