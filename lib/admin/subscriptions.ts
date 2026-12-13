import { prisma } from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/auth/errors";
import { SubscriptionStatus } from "@/generated/prisma/client";
import {
  dateRangeParams,
  enumParam,
  parsePageParams,
  paginated,
  requireBody,
  searchString,
} from "@/lib/admin/shared";
import { optionalStringField } from "@/lib/admin/shared";
import { isRecord } from "@/lib/auth/validation";
import {
  activateSubscription,
  applyTerminalSubscriptionState,
} from "@/lib/subscriptions/service";

const SUBSCRIPTION_STATUSES = new Set(Object.values(SubscriptionStatus) as string[]);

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
  customer: { select: { id: true, name: true, email: true, phone: true } },
  providerBusiness: { select: { id: true, slug: true, businessName: true } },
  plan: { select: { id: true, name: true, slug: true } },
  _count: { select: { meals: true, orders: true, payments: true } },
} as const;

export async function listSubscriptions(searchParams: URLSearchParams) {
  const params = parsePageParams(searchParams);
  const q = searchString(searchParams);
  const status = enumParam(searchParams, "status", SUBSCRIPTION_STATUSES) as SubscriptionStatus | undefined;
  const { from, to } = dateRangeParams(searchParams);
  const providerId = searchParams.get("providerId");
  const customerId = searchParams.get("customerId");
  const planId = searchParams.get("planId");

  const where: Record<string, unknown> = {};
  if (status) where.status = status;
  if (providerId) where.providerBusinessId = providerId;
  if (customerId) where.customerId = customerId;
  if (planId) where.planId = planId;
  if (from || to) {
    where.createdAt = {
      ...(from ? { gte: from } : {}),
      ...(to ? { lte: to } : {}),
    };
  }
  if (q) {
    where.OR = [
      { planName: { contains: q, mode: "insensitive" } },
      { customer: { OR: [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
      ] } },
      { providerBusiness: { businessName: { contains: q, mode: "insensitive" } } },
    ];
  }

  const [total, items] = await Promise.all([
    prisma.subscription.count({ where }),
    prisma.subscription.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: params.skip,
      take: params.take,
      select: subscriptionListSelect,
    }),
  ]);
  return paginated(items, total, params);
}

export async function getSubscription(id: string) {
  const subscription = await prisma.subscription.findUnique({
    where: { id },
    select: {
      id: true,
      status: true,
      fulfillment: true,
      startDate: true,
      endDate: true,
      addressId: true,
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
      adminNotes: true,
      createdAt: true,
      updatedAt: true,
      customer: { select: { id: true, name: true, email: true, phone: true } },
      providerBusiness: { select: { id: true, slug: true, businessName: true, city: true } },
      plan: { select: { id: true, name: true, slug: true, durationDays: true, mealsPerDay: true, totalMeals: true } },
      address: {
        select: { id: true, label: true, line1: true, line2: true, city: true, state: true, pincode: true },
      },
      meals: {
        orderBy: [{ serviceDate: "asc" }, { mealType: "asc" }],
        take: 200,
        select: {
          id: true,
          serviceDate: true,
          mealType: true,
          scheduleStatus: true,
          fulfillmentStatus: true,
          serviceTime: true,
          skipReason: true,
          pauseReason: true,
          orderItem: {
            select: {
              order: {
                select: { id: true, orderNumber: true, status: true, serviceDate: true, total: true },
              },
            },
          },
        },
      },
      pauses: {
        orderBy: { startDate: "asc" },
        select: { id: true, startDate: true, endDate: true, reason: true, status: true, createdAt: true },
      },
      skips: {
        orderBy: { serviceDate: "asc" },
        take: 100,
        select: { id: true, serviceDate: true, mealType: true, reason: true, status: true, createdAt: true },
      },
      orders: {
        orderBy: { placedAt: "desc" },
        take: 20,
        select: { id: true, orderNumber: true, status: true, serviceDate: true, total: true, placedAt: true },
      },
      payments: {
        select: { id: true, paymentNumber: true, amount: true, status: true, method: true, paidAt: true },
      },
    },
  });
  if (!subscription) throw notFound("Subscription not found");
  return subscription;
}

const ADMIN_TRANSITIONS: Record<SubscriptionStatus, SubscriptionStatus[]> = {
  PENDING: ["ACTIVE", "CANCELLED"],
  ACTIVE: ["PAUSED", "CANCELLED", "EXPIRED"],
  PAUSED: ["ACTIVE", "CANCELLED"],
  EXPIRED: [],
  CANCELLED: [],
};

export async function updateSubscription(id: string, body: unknown) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");

  const statusValue = body.status !== undefined ? String(body.status).toUpperCase() : undefined;
  if (statusValue !== undefined && !SUBSCRIPTION_STATUSES.has(statusValue)) {
    throw badRequest("Invalid subscription status");
  }
  const adminNotes = optionalStringField(body, "adminNotes", 2000);
  const cancellationReason = optionalStringField(body, "cancellationReason", 500);

  const subscription = await prisma.subscription.findUnique({
    where: { id },
    select: { id: true, status: true },
  });
  if (!subscription) throw notFound("Subscription not found");

  const data: Record<string, unknown> = {};
  if (adminNotes !== undefined) data.adminNotes = adminNotes;

  const activating =
    statusValue === SubscriptionStatus.ACTIVE && subscription.status === SubscriptionStatus.PENDING;
  const terminating =
    statusValue !== undefined &&
    (statusValue === SubscriptionStatus.CANCELLED || statusValue === SubscriptionStatus.EXPIRED) &&
    subscription.status !== statusValue;

  if (statusValue) {
    const status = statusValue as SubscriptionStatus;
    if (status === subscription.status) throw badRequest("Subscription is already in this status");
    const allowed = ADMIN_TRANSITIONS[subscription.status] ?? [];
    if (!allowed.includes(status)) {
      throw badRequest(`Cannot transition subscription from ${subscription.status} to ${status}`);
    }
    if (!activating) data.status = status;
    if (status === SubscriptionStatus.CANCELLED) {
      data.cancelledAt = new Date();
      if (cancellationReason) data.cancellationReason = cancellationReason;
    }
  }

  if (Object.keys(data).length === 0 && !activating) {
    throw badRequest("No updatable fields provided");
  }

  if (activating) {
    // Activation goes through the shared boundary: computes endDate from the
    // plan snapshot and generates the meal schedule. Admin notes are applied
    // separately since financial snapshots are never touched here.
    if (Object.keys(data).length > 0) {
      await prisma.subscription.update({ where: { id: subscription.id }, data });
    }
    await activateSubscription(subscription.id);
    return prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
      select: { id: true, status: true, adminNotes: true, cancelledAt: true, updatedAt: true },
    });
  }

  const updated = await prisma.subscription.update({
    where: { id: subscription.id },
    data,
    select: { id: true, status: true, adminNotes: true, cancelledAt: true, updatedAt: true },
  });

  if (terminating) {
    await prisma.$transaction((tx) =>
      applyTerminalSubscriptionState(tx, subscription.id)
    );
  }

  return updated;
}
