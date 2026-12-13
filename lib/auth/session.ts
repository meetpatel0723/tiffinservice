import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";

export const SESSION_COOKIE_NAME = "tiffinwala_session";
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const REMEMBER_TTL_SECONDS = 30 * 24 * 60 * 60;

const userSelect = {
  id: true,
  email: true,
  phone: true,
  name: true,
  avatarUrl: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  roles: { select: { role: true, createdAt: true } },
  customerProfile: { select: { id: true, displayName: true, defaultAddressId: true } },
  providerProfile: {
    select: {
      id: true,
      displayName: true,
      phone: true,
      whatsapp: true,
      status: true,
      onboardingCompleted: true,
      businesses: { select: { id: true, slug: true, businessName: true, status: true, isPublished: true } },
    },
  },
  adminProfile: {
    select: {
      id: true,
      status: true,
      adminRoleId: true,
      role: {
        select: {
          id: true,
          name: true,
          description: true,
          isSystem: true,
          rolePermissions: { select: { permission: { select: { id: true, key: true, description: true } } } },
        },
      },
    },
  },
};

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(userId: string, options: { rememberMe?: boolean; ipAddress?: string; userAgent?: string }) {
  const token = randomBytes(32).toString("base64url");
  const maxAge = options.rememberMe ? REMEMBER_TTL_SECONDS : SESSION_TTL_SECONDS;
  const expiresAt = new Date(Date.now() + maxAge * 1000);

  await prisma.session.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      expiresAt,
      ipAddress: options.ipAddress?.slice(0, 120),
      userAgent: options.userAgent?.slice(0, 500),
    },
  });

  return { token, maxAge };
}

export function setSessionCookie(response: NextResponse, token: string, maxAge: number) {
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  });
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export async function getSessionToken() {
  const store = await cookies();
  return store.get(SESSION_COOKIE_NAME)?.value ?? null;
}

export async function getSessionUser() {
  const token = await getSessionToken();
  if (!token) return null;

  const session = await prisma.session.findFirst({
    where: { tokenHash: hashToken(token), revokedAt: null, expiresAt: { gt: new Date() } },
    include: { user: { select: userSelect } },
    orderBy: { createdAt: "desc" },
  });

  return session?.user ?? null;
}

export async function destroySession(token: string) {
  await prisma.session.updateMany({
    where: { tokenHash: hashToken(token), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export type AuthUser = NonNullable<Awaited<ReturnType<typeof getSessionUser>>>;
