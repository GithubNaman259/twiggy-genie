/**
 * @module web/lib/auth
 * @requirement M1, M4
 * @why  Stores the user's tw_... bearer token exclusively in an httpOnly, SameSite=Lax
 *       cookie inside the Next.js BFF so browser JS never sees or persists tokens.
 */

import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getWebConfig } from "./env";

export async function getSessionToken(): Promise<string | null> {
  const config = getWebConfig();
  const store = await cookies();
  const value = store.get(config.sessionCookieName)?.value;
  return value && value.startsWith("tw_") ? value : null;
}

export function attachSessionCookie(res: NextResponse, token: string): NextResponse {
  const config = getWebConfig();
  res.cookies.set({
    name: config.sessionCookieName,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: config.sessionCookieSecure,
    path: "/",
    maxAge: 60 * 60 * 24 * 14, // 14 days
  });
  return res;
}

export function clearSessionCookie(res: NextResponse): NextResponse {
  const config = getWebConfig();
  res.cookies.set({
    name: config.sessionCookieName,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: config.sessionCookieSecure,
    path: "/",
    maxAge: 0,
  });
  return res;
}

/**
 * Proxies a JSON request from the Next.js BFF to apps/api with the user's cookie token.
 */
export async function apiFetch(
  path: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<{ status: number; data: unknown }> {
  const config = getWebConfig();
  const token = options.token !== undefined ? options.token : await getSessionToken();
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers["authorization"] = `Bearer ${token}`;
  }
  const res = await fetch(`${config.apiBaseUrl}${path}`, {
    ...options,
    headers,
    cache: "no-store",
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

/**
 * Basic Origin guard for mutating BFF routes (defense in depth alongside SameSite=Lax).
 */
export function assertSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  const host = req.headers.get("host");
  if (!host) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
