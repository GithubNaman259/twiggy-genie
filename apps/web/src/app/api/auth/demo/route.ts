import { NextResponse } from "next/server";
import { apiFetch, assertSameOrigin, attachSessionCookie } from "@/lib/auth";

/**
 * One-click guest/demo sign-in for incognito reviewers using the public eval token contract.
 */
export async function POST(req: Request) {
  if (!assertSameOrigin(req)) {
    return NextResponse.json({ error: { message: "Cross-origin request blocked." } }, { status: 403 });
  }
  const raw = (await req.json().catch(() => ({}))) as {
    diet?: string;
    allergens?: string[];
    city?: string;
    budget?: number;
  };
  const { status, data } = await apiFetch("/api/eval/token", {
    method: "POST",
    token: null,
    body: JSON.stringify({
      diet: raw.diet ?? "veg",
      allergens: raw.allergens ?? ["peanut"],
      city: raw.city ?? "Bengaluru",
      budget: raw.budget ?? 500,
    }),
  });
  const payload = data as { token?: string };
  if (status === 200 && payload.token) {
    const profileRes = await apiFetch("/api/profile", { token: payload.token });
    const res = NextResponse.json({ ok: true, ...(profileRes.data as Record<string, unknown>) });
    return attachSessionCookie(res, payload.token);
  }
  return NextResponse.json(data, { status });
}
