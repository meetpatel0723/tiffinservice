import { prisma } from "@/lib/prisma";
import { UserRoleType, ProviderVerificationStatus, ProviderStatus } from "@/generated/prisma/client";

export async function getDashboardStats() {
  const [
    totalCustomers,
    totalProviders,
    pendingApprovals,
    approvedProviders,
    rejectedProviders,
    totalFoodItems,
    activePlans,
    totalOrders,
    totalSubscriptions,
    activeSubscriptions,
    openComplaints,
    pendingReviews,
  ] = await Promise.all([
    prisma.userRole.count({ where: { role: UserRoleType.CUSTOMER } }),
    prisma.userRole.count({ where: { role: UserRoleType.PROVIDER } }),
    prisma.providerBusiness.count({
      where: {
        deletedAt: null,
        status: { in: [ProviderStatus.PENDING, ProviderStatus.DRAFT] },
        verification: { status: ProviderVerificationStatus.PENDING },
      },
    }),
    prisma.providerBusiness.count({ where: { deletedAt: null, status: ProviderStatus.APPROVED } }),
    prisma.providerBusiness.count({ where: { deletedAt: null, status: ProviderStatus.REJECTED } }),
    prisma.foodItem.count({ where: { deletedAt: null } }),
    prisma.subscriptionPlan.count({ where: { isActive: true, deletedAt: null } }),
    prisma.order.count(),
    prisma.subscription.count(),
    prisma.subscription.count({ where: { status: "ACTIVE" } }),
    prisma.complaint.count({ where: { status: { in: ["OPEN", "IN_PROGRESS"] } } }),
    prisma.review.count({ where: { status: "PENDING" } }),
  ]);

  return {
    customers: { total: totalCustomers },
    providers: { total: totalProviders, pendingApprovals, approved: approvedProviders, rejected: rejectedProviders },
    foodItems: { total: totalFoodItems },
    subscriptionPlans: { active: activePlans },
    orders: { total: totalOrders },
    subscriptions: { total: totalSubscriptions, active: activeSubscriptions },
    complaints: { open: openComplaints },
    reviews: { pending: pendingReviews },
  };
}

export async function getRecentActivity(limit = 15) {
  const logs = await prisma.adminActivityLog.findMany({
    orderBy: { createdAt: "desc" },
    take: Math.min(50, Math.max(1, limit)),
    select: {
      id: true,
      action: true,
      entityType: true,
      entityId: true,
      createdAt: true,
      adminUser: { select: { id: true, name: true, email: true } },
    },
  });
  return logs;
}
