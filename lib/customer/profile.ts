import { prisma } from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/auth/errors";
import { parseProfileInput } from "@/lib/customer/validation";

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
  customerProfile: {
    select: {
      id: true,
      displayName: true,
      dateOfBirth: true,
      dietaryPreferences: true,
      defaultAddressId: true,
      defaultAddress: {
        select: {
          id: true,
          label: true,
          line1: true,
          line2: true,
          city: true,
          state: true,
          pincode: true,
          phone: true,
          country: true,
          isDefault: true,
        },
      },
    },
  },
  roles: { select: { role: true } },
} as const;

function getUserWithProfile(userId: string) {
  return prisma.user.findUnique({ where: { id: userId }, select: profileSelect });
}

type UserWithProfile = NonNullable<Awaited<ReturnType<typeof getUserWithProfile>>>;

function serializeProfile(user: UserWithProfile) {
  const { customerProfile, roles, ...account } = user;
  return {
    account: {
      ...account,
      roles: roles.map((role) => role.role),
    },
    profile: customerProfile
      ? {
          id: customerProfile.id,
          displayName: customerProfile.displayName,
          dateOfBirth: customerProfile.dateOfBirth,
          dietaryPreferences: customerProfile.dietaryPreferences,
          defaultAddressId: customerProfile.defaultAddressId,
          defaultAddress: customerProfile.defaultAddress,
        }
      : null,
  };
}

export async function getCustomerProfile(userId: string) {
  const user = await getUserWithProfile(userId);
  if (!user) throw notFound("Customer not found");
  return serializeProfile(user);
}

export async function getCustomerAccount(userId: string) {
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
      createdAt: true,
      updatedAt: true,
      roles: { select: { role: true } },
      customerProfile: {
        select: {
          id: true,
          displayName: true,
          dateOfBirth: true,
          dietaryPreferences: true,
          defaultAddressId: true,
          createdAt: true,
          updatedAt: true,
        },
      },
    },
  });
  if (!user) throw notFound("Customer not found");
  const { roles, ...rest } = user;
  return { ...rest, roles: roles.map((role) => role.role) };
}

export async function updateCustomerProfile(userId: string, body: unknown) {
  const input = parseProfileInput(body);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, customerProfile: { select: { id: true } } },
  });
  if (!user) throw notFound("Customer not found");

  const userData: { name?: string; phone?: string | null; avatarUrl?: string | null } = {};
  if (input.name !== undefined) userData.name = input.name;
  if (input.phone !== undefined) {
    if (input.phone) {
      const conflict = await prisma.user.findFirst({
        where: { phone: input.phone, NOT: { id: userId } },
        select: { id: true },
      });
      if (conflict) throw badRequest("Phone number is already in use");
    }
    userData.phone = input.phone;
  }
  if (input.avatarUrl !== undefined) userData.avatarUrl = input.avatarUrl;

  const profileData: {
    displayName?: string | null;
    dateOfBirth?: Date | null;
    dietaryPreferences?: object;
  } = {};
  if (input.displayName !== undefined) profileData.displayName = input.displayName;
  if (input.dateOfBirth !== undefined) {
    profileData.dateOfBirth = input.dateOfBirth ? new Date(input.dateOfBirth) : null;
  }
  if (input.dietaryPreferences !== undefined) {
    profileData.dietaryPreferences = input.dietaryPreferences as object;
  }

  await prisma.$transaction(async (tx) => {
    if (Object.keys(userData).length > 0) {
      await tx.user.update({ where: { id: userId }, data: userData });
    }
    if (user.customerProfile) {
      if (Object.keys(profileData).length > 0) {
        await tx.customerProfile.update({ where: { id: user.customerProfile.id }, data: profileData });
      }
    } else if (Object.keys(profileData).length > 0) {
      await tx.customerProfile.create({ data: { userId, ...profileData } });
    }
  });

  return getCustomerProfile(userId);
}

export async function updateCustomerAccount(userId: string, body: unknown) {
  // Account updates share the profile payload; parseProfileInput only reads
  // safe keys, so roles, status, and credentials can never be changed here.
  return updateCustomerProfile(userId, body);
}
