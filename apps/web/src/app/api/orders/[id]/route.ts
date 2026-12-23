import { NextResponse } from "next/server";
import { apiFetch } from "@/lib/auth";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const { status, data } = await apiFetch(`/api/orders/${encodeURIComponent(id)}`);
  return NextResponse.json(data, { status });
}
