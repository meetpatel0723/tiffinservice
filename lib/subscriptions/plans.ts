import { prisma } from "@/lib/prisma";
import { notFound } from "@/lib/auth/errors";
import { PUBLIC_PROVIDER_WHERE } from "@/lib/discovery/providers";

const publicPlanSelect = {
  id: true,
  slug: true,
  name: true,
  description: true,
  durationType: true,
  durationDays: true,
  mealsPerDay: true,
  totalMeals: true,
  mealTypes: true,
  serviceDays: true,
  fulfillmentModes: true,
  price: true,
  currency: true,
  includedServices: true,
  skipMealPolicy: true,
  pausePolicy: true,
  maxSkipsPerWeek: true,
  maxPauseDays: true,
  publishedAt: true,
} as const;

/**
 * Public discovery of published subscription plans for an approved,
 * published provider business.
 */
export async function listPublicSubscriptionPlans(providerIdOrSlug: string) {
  const business = await prisma.providerBusiness.findFirst({
    where: {
      ...PUBLIC_PROVIDER_WHERE,
      OR: [{ id: providerIdOrSlug }, { slug: providerIdOrSlug }],
    },
    select: { id: true, slug: true, businessName: true },
  });
  if (!business) throw notFound("Provider not found");

  const plans = await prisma.subscriptionPlan.findMany({
    where: {
      providerBusinessId: business.id,
      isPublished: true,
      isActive: true,
      deletedAt: null,
    },
    select: publicPlanSelect,
    orderBy: [{ price: "asc" }, { createdAt: "asc" }],
  });

  return { provider: business, data: plans };
}
