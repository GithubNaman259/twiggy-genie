import { NextResponse } from "next/server";
import { apiFetch, assertSameOrigin, clearSessionCookie, getSessionToken } from "@/lib/auth";

export async function POST(req: Request) {
  if (!assertSameOrigin(req)) {
    return NextResponse.json({ error: { message: "Cross-origin request blocked." } }, { status: 403 });
  }
  const token = await getSessionToken();
  if (token) {
    await apiFetch("/api/auth/logout", { method: "POST", token });
  }
  const res = NextResponse.json({ ok: true });
  return clearSessionCookie(res);
}
