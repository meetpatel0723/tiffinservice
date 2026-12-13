import { prisma } from "@/lib/prisma";
import { listProviderBusinesses } from "@/lib/provider/business";

export async function getProviderDashboard(providerProfileId: string) {
  const businesses = await listProviderBusinesses(providerProfileId);

  const summaries = await Promise.all(
    businesses.map(async (business) => {
      const [foodItemCount, publishedMenuCount, activePlanCount, verification, profile] = await Promise.all([
        prisma.foodItem.count({ where: { providerBusinessId: business.id, deletedAt: null } }),
        prisma.dailyMenu.count({ where: { providerBusinessId: business.id, isPublished: true } }).then(async (daily) => {
          const weekly = await prisma.weeklyMenu.count({
            where: { providerBusinessId: business.id, isActive: true },
          });
          return daily + weekly;
        }),
        prisma.subscriptionPlan.count({
          where: { providerBusinessId: business.id, isActive: true, isPublished: true, deletedAt: null },
        }),
        prisma.providerVerification.findUnique({
          where: { providerBusinessId: business.id },
          select: { status: true, submittedAt: true, reviewedAt: true },
        }),
        prisma.providerBusiness.findUniqueOrThrow({
          where: { id: business.id },
          select: {
            businessName: true,
            addressLine1: true,
            city: true,
            pincode: true,
            phone: true,
            logoUrl: true,
            coverImageUrl: true,
            providerProfile: { select: { displayName: true, onboardingCompleted: true } },
          },
        }),
      ]);

      const missing: string[] = [];
      if (!profile.providerProfile.displayName) missing.push("displayName");
      if (!profile.businessName) missing.push("businessName");
      if (!profile.addressLine1) missing.push("addressLine1");
      if (!profile.city) missing.push("city");
      if (!profile.pincode) missing.push("pincode");
      if (!profile.phone) missing.push("phone");
      if (!profile.logoUrl && !profile.coverImageUrl) missing.push("image");

      return {
        business: {
          id: business.id,
          slug: business.slug,
          businessName: business.businessName,
          status: business.status,
          isPublished: business.isPublished,
        },
        foodItemCount,
        publishedMenuCount,
        activeSubscriptionPlanCount: activePlanCount,
        verification: {
          status: verification?.status ?? "UNSUBMITTED",
          submittedAt: verification?.submittedAt ?? null,
          reviewedAt: verification?.reviewedAt ?? null,
        },
        profileCompletion: {
          completed: profile.providerProfile.onboardingCompleted || missing.length === 0,
          missing,
        },
      };
    })
  );

  return {
    businesses: summaries,
    totals: {
      businesses: summaries.length,
      foodItems: summaries.reduce((sum, item) => sum + item.foodItemCount, 0),
      publishedMenus: summaries.reduce((sum, item) => sum + item.publishedMenuCount, 0),
      activePlans: summaries.reduce((sum, item) => sum + item.activeSubscriptionPlanCount, 0),
    },
  };
}
