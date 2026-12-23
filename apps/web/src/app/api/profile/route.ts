import { NextResponse } from "next/server";
import { apiFetch, assertSameOrigin, getSessionToken } from "@/lib/auth";

export async function GET() {
  const token = await getSessionToken();
  if (!token) return NextResponse.json({ authenticated: false }, { status: 200 });
  const { status, data } = await apiFetch("/api/profile", { token });
  if (status !== 200) return NextResponse.json({ authenticated: false }, { status: 200 });
  return NextResponse.json({ authenticated: true, ...(data as Record<string, unknown>) });
}

export async function PUT(req: Request) {
  if (!assertSameOrigin(req)) {
    return NextResponse.json({ error: { message: "Cross-origin request blocked." } }, { status: 403 });
  }
  const body = await req.json();
  const { status, data } = await apiFetch("/api/profile", {
    method: "PUT",
    body: JSON.stringify(body),
  });
  return NextResponse.json(data, { status });
}
