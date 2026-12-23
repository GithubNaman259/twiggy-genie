import { NextResponse } from "next/server";
import { apiFetch, assertSameOrigin, attachSessionCookie } from "@/lib/auth";

export async function POST(req: Request) {
  if (!assertSameOrigin(req)) {
    return NextResponse.json({ error: { message: "Cross-origin request blocked." } }, { status: 403 });
  }
  const body = await req.json();
  const { status, data } = await apiFetch("/api/auth/signup", {
    method: "POST",
    body: JSON.stringify(body),
    token: null,
  });
  const payload = data as { token?: string; userId?: string; profile?: unknown; error?: unknown };
  if (status >= 200 && status < 300 && payload.token) {
    const res = NextResponse.json({ userId: payload.userId, profile: payload.profile }, { status });
    return attachSessionCookie(res, payload.token);
  }
  return NextResponse.json(data, { status });
}
