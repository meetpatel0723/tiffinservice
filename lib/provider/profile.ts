import { prisma } from "@/lib/prisma";
import { notFound } from "@/lib/auth/errors";
import { parseProviderProfileInput } from "@/lib/provider/validation";

const profileSelect = {
  id: true,
  email: true,
  phone: true,
  name: true,
  avatarUrl: true,
  status: true,
  emailVerifiedAt: true,
  phoneVerifiedAt: true,
  createdAt: true,
  updatedAt: true,
  providerProfile: {
    select: {
      id: true,
      displayName: true,
      phone: true,
      whatsapp: true,
      status: true,
      onboardingCompleted: true,
      createdAt: true,
      updatedAt: true,
    },
  },
  roles: { select: { role: true } },
} as const;

function getUserWithProfile(userId: string) {
  return prisma.user.findUnique({ where: { id: userId }, select: profileSelect });
}

type UserWithProfile = NonNullable<Awaited<ReturnType<typeof getUserWithProfile>>>;

function serializeProfile(user: UserWithProfile) {
  const { providerProfile, roles, ...account } = user;
  return {
    account: {
      ...account,
      roles: roles.map((role) => role.role),
    },
    profile: providerProfile
      ? {
          id: providerProfile.id,
          displayName: providerProfile.displayName,
          phone: providerProfile.phone,
          whatsapp: providerProfile.whatsapp,
          status: providerProfile.status,
          onboardingCompleted: providerProfile.onboardingCompleted,
          createdAt: providerProfile.createdAt,
          updatedAt: providerProfile.updatedAt,
        }
      : null,
  };
}

export async function getProviderProfile(userId: string) {
  const user = await getUserWithProfile(userId);
  if (!user) throw notFound("Provider not found");
  return serializeProfile(user);
}

export async function getProviderAccount(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      phone: true,
      name: true,
      avatarUrl: true,
      status: true,
      emailVerifiedAt: true,
      phoneVerifiedAt: true,
      lastLoginAt: true,
      createdAt: true,
      updatedAt: true,
      roles: { select: { role: true } },
      providerProfile: {
        select: {
          id: true,
          displayName: true,
          phone: true,
          whatsapp: true,
          status: true,
          onboardingCompleted: true,
          createdAt: true,
          updatedAt: true,
        },
      },
    },
  });
  if (!user) throw notFound("Provider not found");
  const { roles, ...rest } = user;
  return { ...rest, roles: roles.map((role) => role.role) };
}

export async function updateProviderProfile(userId: string, body: unknown) {
  const input = parseProviderProfileInput(body);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, providerProfile: { select: { id: true } } },
  });
  if (!user) throw notFound("Provider not found");

  const userData: { name?: string; avatarUrl?: string | null } = {};
  if (input.name !== undefined) userData.name = input.name;
  if (input.avatarUrl !== undefined) userData.avatarUrl = input.avatarUrl;

  const profileData: { displayName?: string | null; phone?: string | null; whatsapp?: string | null } = {};
  if (input.displayName !== undefined) profileData.displayName = input.displayName;
  if (input.phone !== undefined) profileData.phone = input.phone;
  if (input.whatsapp !== undefined) profileData.whatsapp = input.whatsapp;

  await prisma.$transaction(async (tx) => {
    if (Object.keys(userData).length > 0) {
      await tx.user.update({ where: { id: userId }, data: userData });
    }
    if (user.providerProfile) {
      if (Object.keys(profileData).length > 0) {
        await tx.providerProfile.update({ where: { id: user.providerProfile.id }, data: profileData });
      }
    } else if (Object.keys(profileData).length > 0) {
      await tx.providerProfile.create({ data: { userId, ...profileData } });
    }
  });

  return getProviderProfile(userId);
}

export async function updateProviderAccount(userId: string, body: unknown) {
  // Account updates share the profile payload; only safe keys are parsed, so
  // roles, status, and credentials can never be changed here.
  return updateProviderProfile(userId, body);
}
