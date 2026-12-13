import { prisma } from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/auth/errors";
import { parseAddressInput } from "@/lib/customer/validation";

const addressSelect = {
  id: true,
  label: true,
  line1: true,
  line2: true,
  city: true,
  state: true,
  pincode: true,
  phone: true,
  country: true,
  latitude: true,
  longitude: true,
  isDefault: true,
  createdAt: true,
  updatedAt: true,
} as const;

export async function listAddresses(userId: string) {
  return prisma.address.findMany({
    where: { userId },
    select: addressSelect,
    orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
  });
}

async function getOwnedAddress(userId: string, addressId: string) {
  const address = await prisma.address.findFirst({
    where: { id: addressId, userId },
    select: { id: true },
  });
  if (!address) throw notFound("Address not found");
  return address;
}

export async function getAddress(userId: string, addressId: string) {
  await getOwnedAddress(userId, addressId);
  return prisma.address.findUniqueOrThrow({ where: { id: addressId }, select: addressSelect });
}

export async function createAddress(userId: string, body: unknown) {
  const input = parseAddressInput(body);

  return prisma.$transaction(async (tx) => {
    if (input.isDefault) {
      await tx.address.updateMany({ where: { userId }, data: { isDefault: false } });
    }
    const address = await tx.address.create({
      data: { userId, ...input },
      select: addressSelect,
    });
    if (address.isDefault) {
      await tx.customerProfile.upsert({
        where: { userId },
        create: { userId, defaultAddressId: address.id },
        update: { defaultAddressId: address.id },
      });
    }
    return address;
  });
}

export async function updateAddress(userId: string, addressId: string, body: unknown) {
  await getOwnedAddress(userId, addressId);
  const input = parseAddressInput(body, true);
  if (Object.keys(input).length === 0) throw badRequest("No supported fields provided");

  return prisma.$transaction(async (tx) => {
    if (input.isDefault === true) {
      await tx.address.updateMany({ where: { userId, id: { not: addressId } }, data: { isDefault: false } });
    }
    const address = await tx.address.update({
      where: { id: addressId },
      data: input,
      select: addressSelect,
    });
    if (input.isDefault === true) {
      await tx.customerProfile.upsert({
        where: { userId },
        create: { userId, defaultAddressId: address.id },
        update: { defaultAddressId: address.id },
      });
    } else if (input.isDefault === false) {
      await tx.customerProfile.updateMany({
        where: { userId, defaultAddressId: addressId },
        data: { defaultAddressId: null },
      });
    }
    return address;
  });
}

export async function deleteAddress(userId: string, addressId: string) {
  await getOwnedAddress(userId, addressId);
  await prisma.$transaction(async (tx) => {
    await tx.address.delete({ where: { id: addressId } });
    await tx.customerProfile.updateMany({
      where: { userId, defaultAddressId: addressId },
      data: { defaultAddressId: null },
    });
  });
  return { ok: true };
}

export async function setDefaultAddress(userId: string, addressId: string) {
  await getOwnedAddress(userId, addressId);
  await prisma.$transaction(async (tx) => {
    await tx.address.updateMany({ where: { userId, id: { not: addressId } }, data: { isDefault: false } });
    await tx.address.update({ where: { id: addressId }, data: { isDefault: true } });
    await tx.customerProfile.upsert({
      where: { userId },
      create: { userId, defaultAddressId: addressId },
      update: { defaultAddressId: addressId },
    });
  });
  return getAddress(userId, addressId);
}
