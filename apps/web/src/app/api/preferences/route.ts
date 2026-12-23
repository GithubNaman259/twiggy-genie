import { NextResponse } from "next/server";
import { apiFetch } from "@/lib/auth";

export async function GET() {
  const { status, data } = await apiFetch("/api/preferences");
  return NextResponse.json(data, { status });
}
