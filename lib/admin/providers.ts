import { prisma } from "@/lib/prisma";
import { notFound, badRequest, forbidden } from "@/lib/auth/errors";
import { AccountStatus, ProviderStatus, ProviderVerificationStatus } from "@/generated/prisma/client";
import { enumParam, parsePageParams, paginated, searchString } from "@/lib/admin/shared";
import { optionalStringField, requireBody } from "@/lib/admin/shared";
import { isRecord } from "@/lib/auth/validation";

const PROVIDER_BUSINESS_STATUSES = new Set(["DRAFT", "PENDING", "APPROVED", "REJECTED", "SUSPENDED"]);
const VERIFICATION_STATUSES = new Set(Object.values(ProviderVerificationStatus) as string[]);
const ACCOUNT_STATUSES = new Set(["ACTIVE", "SUSPENDED", "DEACTIVATED"]);
const BUSINESS_TYPES = new Set(["HOME_KITCHEN", "CLOUD_KITCHEN", "RESTAURANT", "CATERER"]);

const providerListSelect = {
  id: true,
  slug: true,
  businessName: true,
  businessType: true,
  status: true,
  isPublished: true,
  city: true,
  state: true,
  pincode: true,
  ratingAverage: true,
  totalReviews: true,
  createdAt: true,
  providerProfile: {
    select: {
      id: true,
      displayName: true,
      phone: true,
      status: true,
      user: { select: { id: true, name: true, email: true, phone: true, status: true, createdAt: true } },
    },
  },
  verification: { select: { id: true, status: true, submittedAt: true, reviewedAt: true } },
  _count: { select: { foodItems: true, orders: true, subscriptions: true, documents: true } },
} as const;

export async function listProviders(searchParams: URLSearchParams) {
  const params = parsePageParams(searchParams);
  const q = searchString(searchParams);
  const status = searchParams.get("status")?.toUpperCase();
  const verificationStatus = enumParam(searchParams, "verificationStatus", VERIFICATION_STATUSES) as
    | ProviderVerificationStatus
    | undefined;
  const businessType = searchParams.get("businessType")?.toUpperCase();
  const city = searchString(searchParams, "city");
  const isPublishedParam = searchParams.get("isPublished");

  const where: Record<string, unknown> = { deletedAt: null };
  if (q) {
    where.OR = [
      { businessName: { contains: q, mode: "insensitive" } },
      { slug: { contains: q, mode: "insensitive" } },
      { city: { contains: q, mode: "insensitive" } },
      { providerProfile: { user: { OR: [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
      ] } } },
    ];
  }
  if (status && PROVIDER_BUSINESS_STATUSES.has(status)) where.status = status as ProviderStatus;
  if (businessType && BUSINESS_TYPES.has(businessType)) where.businessType = businessType;
  if (city) where.city = { contains: city, mode: "insensitive" };
  if (isPublishedParam === "true" || isPublishedParam === "false") where.isPublished = isPublishedParam === "true";
  if (verificationStatus) {
    where.verification = { status: verificationStatus };
  }

  const [total, items] = await Promise.all([
    prisma.providerBusiness.count({ where }),
    prisma.providerBusiness.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: params.skip,
      take: params.take,
      select: providerListSelect,
    }),
  ]);

  return paginated(items, total, params);
}

export async function getProvider(idOrSlug: string) {
  const business = await prisma.providerBusiness.findFirst({
    where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }], deletedAt: null },
    select: {
      id: true,
      slug: true,
      businessName: true,
      tagline: true,
      description: true,
      businessType: true,
      status: true,
      isPublished: true,
      publishedAt: true,
      addressLine1: true,
      addressLine2: true,
      city: true,
      state: true,
      pincode: true,
      country: true,
      latitude: true,
      longitude: true,
      phone: true,
      whatsapp: true,
      coverImageUrl: true,
      logoUrl: true,
      deliveryMode: true,
      baseDeliveryFee: true,
      minOrderAmount: true,
      prepTimeMinutes: true,
      avgDeliveryTimeMinutes: true,
      establishedYear: true,
      homeCook: true,
      ratingAverage: true,
      totalReviews: true,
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
          adminNotes: true,
          createdAt: true,
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              avatarUrl: true,
              status: true,
              emailVerifiedAt: true,
              phoneVerifiedAt: true,
              lastLoginAt: true,
              createdAt: true,
            },
          },
        },
      },
      verification: {
        select: {
          id: true,
          status: true,
          submittedAt: true,
          reviewedAt: true,
          reviewedById: true,
          rejectionReason: true,
          infoRequestedNotes: true,
          internalNotes: true,
          createdAt: true,
          updatedAt: true,
        },
      },
      documents: {
        orderBy: [{ type: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          type: true,
          title: true,
          mimeType: true,
          fileSize: true,
          status: true,
          rejectionReason: true,
          reviewedAt: true,
          createdAt: true,
        },
      },
      serviceAreas: {
        where: { isActive: true },
        select: {
          id: true,
          deliveryAvailable: true,
          deliveryFee: true,
          minOrderAmount: true,
          location: { select: { id: true, type: true, name: true, slug: true, pincode: true } },
        },
      },
      subscriptionPlans: {
        where: { deletedAt: null },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          name: true,
          slug: true,
          price: true,
          durationDays: true,
          mealsPerDay: true,
          totalMeals: true,
          isPublished: true,
          isActive: true,
          createdAt: true,
        },
      },
      foodItems: {
        where: { deletedAt: null },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
          id: true,
          name: true,
          slug: true,
          price: true,
          foodType: true,
          isAvailable: true,
          isPublished: true,
          category: { select: { id: true, name: true, slug: true } },
          createdAt: true,
        },
      },
      dailyMenus: {
        orderBy: { date: "desc" },
        take: 14,
        select: {
          id: true,
          date: true,
          isPublished: true,
          breakfastAvailable: true,
          lunchAvailable: true,
          snackAvailable: true,
          dinnerAvailable: true,
          _count: { select: { items: true } },
        },
      },
      weeklyMenus: {
        orderBy: { updatedAt: "desc" },
        take: 10,
        select: {
          id: true,
          name: true,
          isActive: true,
          effectiveFrom: true,
          effectiveTo: true,
          _count: { select: { items: true } },
        },
      },
      _count: {
        select: {
          foodItems: true,
          orders: true,
          subscriptions: true,
          reviews: true,
          dailyMenus: true,
          weeklyMenus: true,
        },
      },
    },
  });
  if (!business) throw notFound("Provider business not found");
  return business;
}

export async function updateProvider(idOrSlug: string, body: unknown) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");

  const business = await prisma.providerBusiness.findFirst({
    where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }], deletedAt: null },
    select: { id: true, status: true, providerProfileId: true, providerProfile: { select: { userId: true, status: true } } },
  });
  if (!business) throw notFound("Provider business not found");

  const data: Record<string, unknown> = {};

  const statusValue = body.status;
  if (statusValue !== undefined) {
    const normalized = String(statusValue).toUpperCase();
    if (!PROVIDER_BUSINESS_STATUSES.has(normalized)) {
      throw badRequest("status must be DRAFT, PENDING, APPROVED, REJECTED or SUSPENDED");
    }
    // Approval/rejection decisions must go through the verification workflow.
    if (["APPROVED", "REJECTED"].includes(normalized)) {
      throw forbidden("Use the verification review endpoints to approve or reject providers");
    }
    data.status = normalized as ProviderStatus;
  }

  const isPublished = body.isPublished;
  if (typeof isPublished === "boolean") {
    if (isPublished && business.status !== ProviderStatus.APPROVED) {
      throw badRequest("Only approved providers can be published");
    }
    data.isPublished = isPublished;
    if (isPublished) data.publishedAt = new Date();
  }

  const adminNotes = optionalStringField(body, "adminNotes", 2000);
  if (adminNotes !== undefined) {
    await prisma.providerProfile.update({
      where: { id: business.providerProfileId },
      data: { adminNotes },
    });
  }

  // Account-level status lives on the provider profile and the backing user.
  const accountStatusValue = body.accountStatus;
  if (accountStatusValue !== undefined) {
    const normalized = String(accountStatusValue).toUpperCase();
    if (!ACCOUNT_STATUSES.has(normalized)) throw badRequest("accountStatus must be ACTIVE, SUSPENDED or DEACTIVATED");
    const status = normalized as AccountStatus;
    await prisma.$transaction([
      prisma.providerProfile.update({ where: { id: business.providerProfileId }, data: { status } }),
      prisma.user.update({ where: { id: business.providerProfile.userId }, data: { status } }),
      // Suspend all of the provider's businesses when the account is deactivated.
      ...(status !== AccountStatus.ACTIVE
        ? [prisma.providerBusiness.updateMany({ where: { providerProfileId: business.providerProfileId }, data: { status: ProviderStatus.SUSPENDED } })]
        : []),
    ]);
  }

  const updated = await prisma.providerBusiness.update({
    where: { id: business.id },
    data,
    select: { id: true, slug: true, businessName: true, status: true, isPublished: true, updatedAt: true },
  });
  return updated;
}
