import { NextResponse } from "next/server";
import { apiFetch } from "@/lib/auth";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const { search } = new URL(req.url);
  const { status, data } = await apiFetch(
    `/api/restaurants/${encodeURIComponent(id)}/menu${search}`,
  );
  return NextResponse.json(data, { status });
}
