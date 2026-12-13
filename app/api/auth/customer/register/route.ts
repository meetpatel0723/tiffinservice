import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth/password";
import { createSessionForRequest, getPublicUser } from "@/lib/auth/service";
import { setSessionCookie } from "@/lib/auth/session";
import { getClientIp, rateLimit } from "@/lib/auth/rate-limit";
import { isRecord, isValidEmail, isValidPassword, isValidPhone, normalizeEmail, normalizePhone, str } from "@/lib/auth/validation";
import { handleAuthError, jsonError } from "@/lib/auth/http";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (!isRecord(body)) return jsonError(400, "Invalid request body");
    const name = str(body.name);
    const email = normalizeEmail(str(body.email));
    const phone = normalizePhone(str(body.phone));
    const password = str(body.password);
    const rememberMe = Boolean(body.rememberMe);

    if (name.length < 2 || name.length > 120) return jsonError(400, "Name must be 2-120 characters");
    if (!isValidEmail(email)) return jsonError(400, "Enter a valid email");
    if (phone && !isValidPhone(phone)) return jsonError(400, "Enter a valid 10-digit mobile number");
    if (!isValidPassword(password)) return jsonError(400, "Password must be 8-128 characters");

    const ip = getClientIp(request);
    const limit = rateLimit(`customer-register:${ip}:${email}`, 5, 60 * 60 * 1000);
    if (!limit.ok) return jsonError(429, "Too many registration attempts", { retryAfter: limit.retryAfter });

    const existing = await prisma.user.findFirst({
      where: { OR: [{ email }, ...(phone ? [{ phone }] : [])] },
      select: { id: true },
    });
    if (existing) return jsonError(409, "An account with this email or phone already exists");

    const passwordHash = await hashPassword(password);
    const created = await prisma.user.create({
      data: {
        name,
        email,
        phone: phone || null,
        passwordHash,
        roles: { create: { role: UserRoleType.CUSTOMER } },
        customerProfile: { create: { displayName: name } },
      },
      select: { id: true },
    });

    const session = await createSessionForRequest(created.id, request, rememberMe);
    const user = await getPublicUser(created.id);
    const response = NextResponse.json({ user }, { status: 201 });
    setSessionCookie(response, session.token, session.maxAge);
    return response;
  } catch (error) {
    return handleAuthError(error);
  }
}
