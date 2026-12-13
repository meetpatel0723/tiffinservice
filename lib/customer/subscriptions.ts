import { prisma } from "@/lib/prisma";
import { notFound } from "@/lib/auth/errors";
import { SubscriptionStatus, type Prisma } from "@/generated/prisma/client";
import { parsePageParams } from "@/lib/customer/validation";
import { dateRangeParams, enumParam, searchString } from "@/lib/admin/shared";
import {
  cancelSubscription,
  getSubscriptionDetail,
  listSubscriptionMeals,
  pauseSubscription,
  purchaseSubscription,
  resumeSubscription,
  skipSubscriptionMeal,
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
  providerBusiness: { select: { id: true, slug: true, businessName: true } },
  plan: { select: { id: true, name: true, slug: true } },
  _count: { select: { meals: true, orders: true } },
} as const;

export async function listCustomerSubscriptions(userId: string, searchParams: URLSearchParams) {
  const params = parsePageParams(searchParams);
  const status = enumParam(searchParams, "status", SUBSCRIPTION_STATUSES) as
    | SubscriptionStatus
    | undefined;
  const { from, to } = dateRangeParams(searchParams);
  const q = searchString(searchParams);

  const where: Prisma.SubscriptionWhereInput = { customerId: userId };
  if (status) where.status = status;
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

export async function createCustomerSubscription(userId: string, body: unknown) {
  return purchaseSubscription(userId, body);
}

async function getOwnedSubscription(userId: string, id: string) {
  const subscription = await prisma.subscription.findFirst({
    where: { id, customerId: userId },
    select: { id: true },
  });
  if (!subscription) throw notFound("Subscription not found");
  return subscription;
}

export async function getCustomerSubscription(userId: string, id: string) {
  await getOwnedSubscription(userId, id);
  return getSubscriptionDetail(id);
}

export async function listCustomerSubscriptionMeals(userId: string, id: string) {
  await getOwnedSubscription(userId, id);
  return listSubscriptionMeals(id);
}

export async function cancelCustomerSubscription(userId: string, id: string, body: unknown) {
  await getOwnedSubscription(userId, id);
  return cancelSubscription(userId, id, body);
}

export async function pauseCustomerSubscription(userId: string, id: string, body: unknown) {
  await getOwnedSubscription(userId, id);
  return pauseSubscription(userId, id, body);
}

export async function resumeCustomerSubscription(userId: string, id: string) {
  await getOwnedSubscription(userId, id);
  return resumeSubscription(userId, id);
}

export async function skipCustomerSubscriptionMeal(
  userId: string,
  id: string,
  body: unknown
) {
  await getOwnedSubscription(userId, id);
  return skipSubscriptionMeal(userId, id, body);
}
