import { prisma } from "@/lib/prisma";
import { UserRoleType } from "@/generated/prisma/client";
import { dateRangeParams } from "@/lib/admin/shared";

// Basic platform reports over the available models, with optional date filters.
export async function getReportsSummary(searchParams: URLSearchParams) {
  const { from, to } = dateRangeParams(searchParams);
  const dateFilter = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };

  const [
    customers,
    newCustomers,
    providers,
    approvedProviders,
    pendingVerifications,
    foodItems,
    activeFoodItems,
    orders,
    ordersByStatus,
    orderRevenue,
    subscriptions,
    subscriptionsByStatus,
    subscriptionRevenue,
    reviews,
    reviewsByStatus,
    complaintsByStatus,
    coupons,
    couponUsage,
  ] = await Promise.all([
    prisma.userRole.count({ where: { role: UserRoleType.CUSTOMER } }),
    prisma.user.count({ where: { roles: { some: { role: UserRoleType.CUSTOMER } }, createdAt: dateFilter } }),
    prisma.userRole.count({ where: { role: UserRoleType.PROVIDER } }),
    prisma.providerBusiness.count({ where: { status: "APPROVED", deletedAt: null } }),
    prisma.providerVerification.count({ where: { status: "PENDING" } }),
    prisma.foodItem.count({ where: { deletedAt: null } }),
    prisma.foodItem.count({ where: { deletedAt: null, isAvailable: true, isPublished: true } }),
    prisma.order.count({ where: { placedAt: dateFilter } }),
    prisma.order.groupBy({ by: ["status"], where: { placedAt: dateFilter }, _count: { _all: true } }),
    prisma.order.aggregate({ where: { placedAt: dateFilter }, _sum: { total: true }, _avg: { total: true } }),
    prisma.subscription.count({ where: { createdAt: dateFilter } }),
    prisma.subscription.groupBy({ by: ["status"], where: { createdAt: dateFilter }, _count: { _all: true } }),
    prisma.subscription.aggregate({ where: { createdAt: dateFilter }, _sum: { totalAmount: true } }),
    prisma.review.count(),
    prisma.review.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.complaint.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.coupon.count(),
    prisma.couponUsage.count({ where: { usedAt: dateFilter } }),
  ]);

  return {
    period: { from: from?.toISOString() ?? null, to: to?.toISOString() ?? null },
    customers: { total: customers, newInPeriod: newCustomers },
    providers: { total: providers, approved: approvedProviders, pendingVerifications },
    foodItems: { total: foodItems, active: activeFoodItems },
    orders: {
      total: orders,
      byStatus: Object.fromEntries(ordersByStatus.map((row) => [row.status, row._count._all])),
      revenue: orderRevenue._sum.total ?? 0,
      averageOrderValue: orderRevenue._avg.total ?? 0,
    },
    subscriptions: {
      total: subscriptions,
      byStatus: Object.fromEntries(subscriptionsByStatus.map((row) => [row.status, row._count._all])),
      revenue: subscriptionRevenue._sum.totalAmount ?? 0,
    },
    reviews: { total: reviews, byStatus: Object.fromEntries(reviewsByStatus.map((row) => [row.status, row._count._all])) },
    complaints: { byStatus: Object.fromEntries(complaintsByStatus.map((row) => [row.status, row._count._all])) },
    coupons: { total: coupons, usagesInPeriod: couponUsage },
  };
}
