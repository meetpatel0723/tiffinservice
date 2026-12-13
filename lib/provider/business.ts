import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { badRequest, conflict, notFound } from "@/lib/auth/errors";
import { slugify } from "@/lib/auth/validation";
import {
  parseAvailabilityInput,
  parseBusinessHoursInput,
  parseBusinessInput,
  parseServiceAreasInput,
  parseUnavailableDateInput,
  type BusinessInput,
} from "@/lib/provider/validation";
import {
  BusinessType,
  DayOfWeek,
  DeliveryMode,
  MealType,
  type Prisma,
} from "@/generated/prisma/client";

const businessSummarySelect = {
  id: true,
  slug: true,
  businessName: true,
  tagline: true,
  businessType: true,
  status: true,
  isPublished: true,
  city: true,
  state: true,
  pincode: true,
  coverImageUrl: true,
  logoUrl: true,
  deliveryMode: true,
  baseDeliveryFee: true,
  minOrderAmount: true,
  prepTimeMinutes: true,
  avgDeliveryTimeMinutes: true,
  ratingAverage: true,
  totalReviews: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

const businessDetailSelect = {
  ...businessSummarySelect,
  description: true,
  addressLine1: true,
  addressLine2: true,
  country: true,
  latitude: true,
  longitude: true,
  phone: true,
  whatsapp: true,
  establishedYear: true,
  homeCook: true,
  deletedAt: true,
  providerProfile: {
    select: { id: true, displayName: true, phone: true, whatsapp: true },
  },
  verification: {
    select: {
      id: true,
      status: true,
      submittedAt: true,
      reviewedAt: true,
      rejectionReason: true,
      infoRequestedNotes: true,
    },
  },
  serviceAreas: {
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      deliveryAvailable: true,
      deliveryFee: true,
      minOrderAmount: true,
      isActive: true,
      location: { select: { id: true, name: true, type: true, pincode: true } },
    },
  },
  businessHours: {
    orderBy: { dayOfWeek: "asc" },
    select: {
      id: true,
      dayOfWeek: true,
      isOpen: true,
      breakfastStart: true,
      breakfastEnd: true,
      lunchStart: true,
      lunchEnd: true,
      dinnerStart: true,
      dinnerEnd: true,
    },
  },
  availability: {
    select: {
      isOpen: true,
      ordersPaused: true,
      breakfastAvailable: true,
      lunchAvailable: true,
      snackAvailable: true,
      dinnerAvailable: true,
      maxOrdersPerDay: true,
      maxOrdersPerSlot: true,
      prepBufferMinutes: true,
    },
  },
} as const;

export async function getOwnedBusiness(providerProfileId: string, idOrSlug: string) {
  const business = await prisma.providerBusiness.findFirst({
    where: {
      providerProfileId,
      deletedAt: null,
      OR: [{ id: idOrSlug }, { slug: idOrSlug }],
    },
    select: { id: true, slug: true, businessName: true, status: true, isPublished: true },
  });
  if (!business) throw notFound("Business not found");
  return business;
}

export async function listProviderBusinesses(providerProfileId: string) {
  return prisma.providerBusiness.findMany({
    where: { providerProfileId, deletedAt: null },
    select: businessSummarySelect,
    orderBy: { createdAt: "desc" },
  });
}

export async function getProviderBusiness(providerProfileId: string, idOrSlug: string) {
  await getOwnedBusiness(providerProfileId, idOrSlug);
  return prisma.providerBusiness.findFirstOrThrow({
    where: { providerProfileId, deletedAt: null, OR: [{ id: idOrSlug }, { slug: idOrSlug }] },
    select: businessDetailSelect,
  });
}

async function uniqueBusinessSlug(businessName: string) {
  const base = slugify(businessName);
  for (let i = 0; i < 6; i += 1) {
    const slug = i === 0 ? base : `${base}-${randomBytes(3).toString("hex")}`;
    const taken = await prisma.providerBusiness.findUnique({ where: { slug }, select: { id: true } });
    if (!taken) return slug;
  }
  throw conflict("Could not generate a unique business slug");
}

function toBusinessData(input: BusinessInput): Prisma.ProviderBusinessUncheckedUpdateInput {
  const data: Prisma.ProviderBusinessUncheckedUpdateInput = {};
  if (input.businessName !== undefined) data.businessName = input.businessName;
  if (input.tagline !== undefined) data.tagline = input.tagline;
  if (input.description !== undefined) data.description = input.description;
  if (input.businessType !== undefined) data.businessType = input.businessType as BusinessType;
  if (input.addressLine1 !== undefined) data.addressLine1 = input.addressLine1;
  if (input.addressLine2 !== undefined) data.addressLine2 = input.addressLine2;
  if (input.city !== undefined) data.city = input.city;
  if (input.state !== undefined) data.state = input.state;
  if (input.pincode !== undefined) data.pincode = input.pincode;
  if (input.country !== undefined) data.country = input.country ?? "India";
  if (input.latitude !== undefined) data.latitude = input.latitude;
  if (input.longitude !== undefined) data.longitude = input.longitude;
  if (input.phone !== undefined) data.phone = input.phone;
  if (input.whatsapp !== undefined) data.whatsapp = input.whatsapp;
  if (input.coverImageUrl !== undefined) data.coverImageUrl = input.coverImageUrl;
  if (input.logoUrl !== undefined) data.logoUrl = input.logoUrl;
  if (input.deliveryMode !== undefined) data.deliveryMode = input.deliveryMode as DeliveryMode;
  if (input.baseDeliveryFee != null) data.baseDeliveryFee = input.baseDeliveryFee;
  if (input.minOrderAmount != null) data.minOrderAmount = input.minOrderAmount;
  if (input.prepTimeMinutes != null) data.prepTimeMinutes = input.prepTimeMinutes;
  if (input.avgDeliveryTimeMinutes != null) data.avgDeliveryTimeMinutes = input.avgDeliveryTimeMinutes;
  if (input.establishedYear !== undefined) data.establishedYear = input.establishedYear;
  if (input.homeCook !== undefined) data.homeCook = input.homeCook;
  return data;
}

export async function createProviderBusiness(providerProfileId: string, body: unknown) {
  const input = parseBusinessInput(body);
  const profile = await prisma.providerProfile.findUnique({
    where: { id: providerProfileId },
    select: { id: true },
  });
  if (!profile) throw notFound("Provider profile not found");

  const slug = await uniqueBusinessSlug(input.businessName!);
  const business = await prisma.providerBusiness.create({
    data: {
      providerProfileId,
      slug,
      businessName: input.businessName!,
      businessType: input.businessType as BusinessType,
      addressLine1: input.addressLine1 ?? null,
      city: input.city ?? null,
      pincode: input.pincode ?? null,
      state: input.state ?? null,
      country: input.country ?? "India",
      addressLine2: input.addressLine2 ?? null,
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      phone: input.phone ?? null,
      whatsapp: input.whatsapp ?? null,
      tagline: input.tagline ?? null,
      description: input.description ?? null,
      coverImageUrl: input.coverImageUrl ?? null,
      logoUrl: input.logoUrl ?? null,
      deliveryMode: (input.deliveryMode as DeliveryMode | undefined) ?? DeliveryMode.BOTH,
      baseDeliveryFee: input.baseDeliveryFee ?? 0,
      minOrderAmount: input.minOrderAmount ?? 0,
      prepTimeMinutes: input.prepTimeMinutes ?? 15,
      avgDeliveryTimeMinutes: input.avgDeliveryTimeMinutes ?? 30,
      establishedYear: input.establishedYear ?? null,
      homeCook: input.homeCook ?? true,
    },
    select: { id: true, slug: true },
  });

  await prisma.providerProfile.update({
    where: { id: providerProfileId },
    data: { onboardingCompleted: true },
  });

  return getProviderBusiness(providerProfileId, business.id);
}

export async function updateProviderBusiness(providerProfileId: string, idOrSlug: string, body: unknown) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const input = parseBusinessInput(body, true);
  const data = toBusinessData(input);
  // Admin-controlled fields can never be set through this endpoint.
  delete data.status;
  delete data.isPublished;
  delete data.publishedAt;
  delete data.ratingAverage;
  delete data.totalReviews;
  delete data.deletedAt;
  delete data.slug;
  delete data.providerProfileId;

  if (Object.keys(data).length === 0) throw badRequest("No supported fields provided");
  await prisma.providerBusiness.update({ where: { id: business.id }, data });
  return getProviderBusiness(providerProfileId, business.id);
}

export async function getServiceAreas(providerProfileId: string, idOrSlug: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  return prisma.providerServiceArea.findMany({
    where: { providerBusinessId: business.id },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      deliveryAvailable: true,
      deliveryFee: true,
      minOrderAmount: true,
      isActive: true,
      location: { select: { id: true, name: true, type: true, pincode: true } },
    },
  });
}

export async function setServiceAreas(providerProfileId: string, idOrSlug: string, body: unknown) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const areas = parseServiceAreasInput(body);
  const locationIds = [...new Set(areas.map((area) => area.locationId))];

  const locations = await prisma.location.findMany({
    where: { id: { in: locationIds }, status: "ACTIVE" },
    select: { id: true },
  });
  const found = new Set(locations.map((location) => location.id));
  const missing = locationIds.filter((id) => !found.has(id));
  if (missing.length > 0) throw badRequest(`Unknown or inactive location(s): ${missing.join(", ")}`);

  await prisma.$transaction(async (tx) => {
    await tx.providerServiceArea.deleteMany({ where: { providerBusinessId: business.id } });
    if (areas.length > 0) {
      await tx.providerServiceArea.createMany({
        data: areas.map((area) => ({
          providerBusinessId: business.id,
          locationId: area.locationId,
          deliveryAvailable: area.deliveryAvailable ?? true,
          deliveryFee: area.deliveryFee ?? 0,
          minOrderAmount: area.minOrderAmount ?? 0,
          isActive: area.isActive ?? true,
        })),
      });
    }
  });

  return getServiceAreas(providerProfileId, idOrSlug);
}

export async function getBusinessHours(providerProfileId: string, idOrSlug: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  return prisma.businessHours.findMany({
    where: { providerBusinessId: business.id },
    orderBy: { dayOfWeek: "asc" },
    select: {
      id: true,
      dayOfWeek: true,
      isOpen: true,
      breakfastStart: true,
      breakfastEnd: true,
      lunchStart: true,
      lunchEnd: true,
      dinnerStart: true,
      dinnerEnd: true,
    },
  });
}

export async function setBusinessHours(providerProfileId: string, idOrSlug: string, body: unknown) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const hours = parseBusinessHoursInput(body);

  await prisma.$transaction(async (tx) => {
    for (const entry of hours) {
      const data = {
        isOpen: entry.isOpen ?? true,
        breakfastStart: entry.breakfastStart ?? null,
        breakfastEnd: entry.breakfastEnd ?? null,
        lunchStart: entry.lunchStart ?? null,
        lunchEnd: entry.lunchEnd ?? null,
        dinnerStart: entry.dinnerStart ?? null,
        dinnerEnd: entry.dinnerEnd ?? null,
      };
      await tx.businessHours.upsert({
        where: {
          providerBusinessId_dayOfWeek: {
            providerBusinessId: business.id,
            dayOfWeek: entry.dayOfWeek as DayOfWeek,
          },
        },
        create: { providerBusinessId: business.id, dayOfWeek: entry.dayOfWeek as DayOfWeek, ...data },
        update: data,
      });
    }
  });

  return getBusinessHours(providerProfileId, idOrSlug);
}

export async function getAvailability(providerProfileId: string, idOrSlug: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  return prisma.providerAvailability.findUnique({
    where: { providerBusinessId: business.id },
    select: {
      isOpen: true,
      ordersPaused: true,
      breakfastAvailable: true,
      lunchAvailable: true,
      snackAvailable: true,
      dinnerAvailable: true,
      maxOrdersPerDay: true,
      maxOrdersPerSlot: true,
      prepBufferMinutes: true,
    },
  });
}

export async function updateAvailability(providerProfileId: string, idOrSlug: string, body: unknown) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const input = parseAvailabilityInput(body);
  return prisma.providerAvailability.upsert({
    where: { providerBusinessId: business.id },
    create: { providerBusinessId: business.id, ...input },
    update: input,
    select: {
      isOpen: true,
      ordersPaused: true,
      breakfastAvailable: true,
      lunchAvailable: true,
      snackAvailable: true,
      dinnerAvailable: true,
      maxOrdersPerDay: true,
      maxOrdersPerSlot: true,
      prepBufferMinutes: true,
    },
  });
}

export async function listUnavailableDates(providerProfileId: string, idOrSlug: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  return prisma.providerUnavailableDate.findMany({
    where: { providerBusinessId: business.id },
    orderBy: { date: "asc" },
    select: { id: true, date: true, mealType: true, reason: true, createdAt: true },
  });
}

export async function addUnavailableDate(providerProfileId: string, idOrSlug: string, body: unknown) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const input = parseUnavailableDateInput(body);
  return prisma.providerUnavailableDate.create({
    data: {
      providerBusinessId: business.id,
      date: input.date,
      mealType: (input.mealType as MealType | null) ?? null,
      reason: input.reason,
    },
    select: { id: true, date: true, mealType: true, reason: true, createdAt: true },
  });
}

export async function removeUnavailableDate(providerProfileId: string, idOrSlug: string, dateId: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const existing = await prisma.providerUnavailableDate.findFirst({
    where: { id: dateId, providerBusinessId: business.id },
    select: { id: true },
  });
  if (!existing) throw notFound("Unavailable date not found");
  await prisma.providerUnavailableDate.delete({ where: { id: existing.id } });
  return { ok: true };
}
