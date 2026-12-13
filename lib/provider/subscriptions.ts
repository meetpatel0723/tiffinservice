import { prisma } from "@/lib/prisma";
import { notFound } from "@/lib/auth/errors";
import { SubscriptionStatus, type Prisma } from "@/generated/prisma/client";
import { parsePageParams } from "@/lib/customer/validation";
import { dateRangeParams, enumParam, searchString } from "@/lib/admin/shared";

const SUBSCRIPTION_STATUSES = new Set(Object.values(SubscriptionStatus) as string[]);

function providerSubscriptionWhere(
  providerProfileId: string,
  businessId?: string
): Prisma.SubscriptionWhereInput {
  return {
    providerBusiness: {
      providerProfileId,
      ...(businessId ? { id: businessId } : {}),
    },
  };
}

const subscriptionListSelect = {
  id: true,
  status: true,
  planName: true,
  fulfillment: true,
  startDate: true,
  endDate: true,
  planPrice: true,
  totalAmount: true,
  currency: true,
  completedMeals: true,
  skippedMeals: true,
  pausedDays: true,
  nextServiceDate: true,
  createdAt: true,
  customer: { select: { id: true, name: true, phone: true } },
  providerBusiness: { select: { id: true, slug: true, businessName: true } },
  plan: { select: { id: true, name: true, slug: true } },
  _count: { select: { meals: true, orders: true } },
} as const;

export async function listProviderSubscriptions(
  providerProfileId: string,
  searchParams: URLSearchParams,
  businessId?: string
) {
  const params = parsePageParams(searchParams);
  const status = enumParam(searchParams, "status", SUBSCRIPTION_STATUSES) as
    | SubscriptionStatus
    | undefined;
  const { from, to } = dateRangeParams(searchParams);
  const q = searchString(searchParams);
  const planId = searchParams.get("planId")?.trim() || undefined;

  const where = providerSubscriptionWhere(providerProfileId, businessId);
  if (status) where.status = status;
  if (planId) where.planId = planId;
  if (q) where.planName = { contains: q, mode: "insensitive" };
  if (from || to) {
    where.startDate = {
      ...(from ? { gte: from } : {}),
      ...(to ? { lte: to } : {}),
    };
  }

  const [total, items] = await Promise.all([
    prisma.subscription.count({ where }),
    prisma.subscription.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: params.skip,
      take: params.pageSize,
      select: subscriptionListSelect,
    }),
  ]);

  return {
    data: items,
    pagination: {
      page: params.page,
      pageSize: params.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    },
  };
}

const providerSubscriptionDetailSelect = {
  id: true,
  status: true,
  fulfillment: true,
  startDate: true,
  endDate: true,
  planName: true,
  planDescription: true,
  planDurationType: true,
  planDurationDays: true,
  planMealsPerDay: true,
  planDaysPerWeek: true,
  planTotalMeals: true,
  planMealTypes: true,
  planServiceDays: true,
  planFulfillmentModes: true,
  planSkipMealPolicy: true,
  planPausePolicy: true,
  planMaxSkipsPerWeek: true,
  planMaxPauseDays: true,
  planPrice: true,
  pricePerMeal: true,
  totalAmount: true,
  currency: true,
  completedMeals: true,
  skippedMeals: true,
  pausedDays: true,
  nextServiceDate: true,
  cancelledAt: true,
  cancellationReason: true,
  createdAt: true,
  updatedAt: true,
  customer: { select: { id: true, name: true, phone: true } },
  providerBusiness: { select: { id: true, slug: true, businessName: true } },
  plan: { select: { id: true, name: true, slug: true } },
  address: {
    select: { id: true, label: true, line1: true, line2: true, city: true, state: true, pincode: true, phone: true },
  },
  addressSnapshot: true,
  meals: {
    orderBy: [{ serviceDate: "asc" }, { mealType: "asc" }],
    take: 300,
    select: {
      id: true,
      serviceDate: true,
      mealType: true,
      scheduleStatus: true,
      fulfillmentStatus: true,
      serviceTime: true,
      orderItem: {
        select: {
          order: {
            select: { id: true, orderNumber: true, status: true, fulfillment: true, total: true, placedAt: true },
          },
        },
      },
    },
  },
  orders: {
    orderBy: { placedAt: "desc" },
    take: 50,
    select: {
      id: true,
      orderNumber: true,
      status: true,
      serviceDate: true,
      fulfillment: true,
      total: true,
      placedAt: true,
    },
  },
} satisfies Prisma.SubscriptionSelect;

async function findOwnedSubscription(providerProfileId: string, id: string) {
  const subscription = await prisma.subscription.findFirst({
    where: {
      id,
      providerBusiness: { providerProfileId },
    },
    select: { id: true },
  });
  if (!subscription) throw notFound("Subscription not found");
  return subscription;
}

export async function getProviderSubscription(providerProfileId: string, id: string) {
  await findOwnedSubscription(providerProfileId, id);
  return prisma.subscription.findUniqueOrThrow({
    where: { id },
    select: providerSubscriptionDetailSelect,
  });
}

export async function getProviderSubscriptionMeals(
  providerProfileId: string,
  id: string,
  searchParams: URLSearchParams
) {
  await findOwnedSubscription(providerProfileId, id);
  const params = parsePageParams(searchParams);
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const upcoming = searchParams.get("upcoming") === "true";

  const gteValues: Date[] = [];
  const lteValues: Date[] = [];
  if (from) gteValues.push(new Date(`${from}T00:00:00.000Z`));
  if (to) lteValues.push(new Date(`${to}T00:00:00.000Z`));
  if (upcoming) {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    gteValues.push(today);
  }

  const where: Prisma.SubscriptionMealWhereInput = { subscriptionId: id };
  if (gteValues.length > 0 || lteValues.length > 0) {
    where.serviceDate = {
      ...(gteValues.length > 0 ? { gte: new Date(Math.max(...gteValues.map((d) => d.getTime()))) } : {}),
      ...(lteValues.length > 0 ? { lte: new Date(Math.min(...lteValues.map((d) => d.getTime()))) } : {}),
    };
  }

  const [total, items] = await Promise.all([
    prisma.subscriptionMeal.count({ where }),
    prisma.subscriptionMeal.findMany({
      where,
      orderBy: [{ serviceDate: "asc" }, { mealType: "asc" }],
      skip: params.skip,
      take: params.pageSize,
      select: {
        id: true,
        serviceDate: true,
        mealType: true,
        scheduleStatus: true,
        fulfillmentStatus: true,
        serviceTime: true,
        orderItem: {
          select: {
            order: {
              select: { id: true, orderNumber: true, status: true, fulfillment: true, total: true },
            },
          },
        },
      },
    }),
  ]);

  return {
    data: items,
    pagination: {
      page: params.page,
      pageSize: params.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    },
  };
}
