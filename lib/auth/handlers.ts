import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { authenticate, createSessionForRequest, getPublicUser } from "@/lib/auth/service";
import { setSessionCookie } from "@/lib/auth/session";
import { getClientIp, rateLimit } from "@/lib/auth/rate-limit";
import { isRecord, isValidEmail, normalizeEmail, str } from "@/lib/auth/validation";
import { handleAuthError, jsonError } from "@/lib/auth/http";

type LoginOptions = {
  rateLimitKey: string;
  emailOnly?: boolean;
  requireProfile?: "customerProfile" | "providerProfile" | "adminProfile";
};

export async function handleLogin(request: NextRequest, role: UserRoleType, options: LoginOptions) {
  try {
    const body = await request.json().catch(() => null);
    if (!isRecord(body)) return jsonError(400, "Invalid request body");

    const identifier = str(body.identifier ?? body.email);
    const password = str(body.password);
    const rememberMe = Boolean(body.rememberMe);

    if (!identifier) return jsonError(400, options.emailOnly ? "Email is required" : "Email or mobile number is required");
    if (options.emailOnly && !isValidEmail(normalizeEmail(identifier))) return jsonError(400, "Enter a valid email");
    if (!password) return jsonError(400, "Password is required");

    const ip = getClientIp(request);
    const limit = rateLimit(`${options.rateLimitKey}:${ip}:${identifier.toLowerCase()}`, 8, 10 * 60 * 1000);
    if (!limit.ok) return jsonError(429, "Too many login attempts", { retryAfter: limit.retryAfter });

    const credential = await authenticate(identifier, password, [role]);
    if (!credential) return jsonError(401, "Invalid credentials");

    const user = await getPublicUser(credential.id);
    if (!user) return jsonError(401, "Invalid credentials");
    if (options.requireProfile && !(user as Record<string, unknown>)[options.requireProfile]) {
      return jsonError(403, "Account profile not found");
    }

    const session = await createSessionForRequest(user.id, request, rememberMe);
    const response = NextResponse.json({ user });
    setSessionCookie(response, session.token, session.maxAge);
    return response;
  } catch (error) {
    return handleAuthError(error);
  }
}
