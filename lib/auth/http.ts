import { NextResponse } from "next/server";
import { AuthError } from "@/lib/auth/errors";
import { clearSessionCookie, destroySession, getSessionToken } from "@/lib/auth/session";

export function jsonError(status: number, message: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

export function handleAuthError(error: unknown) {
  if (error instanceof AuthError) {
    const headers = error.retryAfter ? { "Retry-After": String(error.retryAfter) } : undefined;
    return NextResponse.json({ error: error.message }, { status: error.status, headers });
  }
  return NextResponse.json({ error: "Internal server error" }, { status: 500 });
}

export async function handleLogout() {
  const token = await getSessionToken();
  if (token) await destroySession(token);
  const response = NextResponse.json({ ok: true });
  clearSessionCookie(response);
  return response;
}
