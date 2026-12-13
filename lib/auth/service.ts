import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { getClientIp } from "@/lib/auth/rate-limit";
import { normalizeEmail, normalizePhone } from "@/lib/auth/validation";
import { UserRoleType } from "@/generated/prisma/client";

const credentialSelect = {
  id: true,
  email: true,
  phone: true,
  name: true,
  passwordHash: true,
  status: true,
  roles: { select: { role: true } },
};

const publicSelect = {
  id: true,
  email: true,
  phone: true,
  name: true,
  avatarUrl: true,
  status: true,
  createdAt: true,
  roles: { select: { role: true } },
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
  adminProfile: { select: { id: true, status: true, adminRoleId: true, role: { select: { id: true, name: true, isSystem: true } } } },
};

export async function findUserByIdentifier(identifier: string) {
  const value = identifier.trim();
  const where = value.includes("@")
    ? { email: normalizeEmail(value) }
    : (() => {
        const phone = normalizePhone(value);
        return { OR: [{ phone }, { phone: `+91${phone}` }] };
      })();

  return prisma.user.findFirst({ where, select: credentialSelect });
}

export async function authenticate(identifier: string, password: string, roles?: UserRoleType[]) {
  const user = await findUserByIdentifier(identifier);
  if (!user?.passwordHash || user.status !== "ACTIVE") return null;

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) return null;
  if (roles?.length && !roles.some((role) => user.roles.some((userRole) => userRole.role === role))) return null;

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  return user;
}

export function getPublicUser(userId: string) {
  return prisma.user.findUnique({ where: { id: userId }, select: publicSelect });
}

export async function createSessionForRequest(userId: string, request: NextRequest, rememberMe = false) {
  return createSession(userId, {
    rememberMe,
    ipAddress: getClientIp(request),
    userAgent: request.headers.get("user-agent") ?? undefined,
  });
}
