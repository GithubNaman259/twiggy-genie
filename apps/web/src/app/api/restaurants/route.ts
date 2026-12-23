import { NextResponse } from "next/server";
import { apiFetch } from "@/lib/auth";

export async function GET(req: Request) {
  const { search } = new URL(req.url);
  const { status, data } = await apiFetch(`/api/restaurants${search}`);
  return NextResponse.json(data, { status });
}
