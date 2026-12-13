import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { badRequest, conflict, notFound } from "@/lib/auth/errors";
import { slugify } from "@/lib/auth/validation";
import { getOwnedBusiness } from "@/lib/provider/business";
import {
  computeTotalMeals,
  parsePlanInput,
  validatePlanConsistency,
  type PlanInput,
} from "@/lib/provider/validation";
import { DayOfWeek, FulfillmentMode, MealType, SubscriptionPlanDuration, type Prisma } from "@/generated/prisma/client";

const planSelect = {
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
  isPublished: true,
  isActive: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

async function uniquePlanSlug(providerBusinessId: string, name: string) {
  const base = slugify(name);
  for (let i = 0; i < 6; i += 1) {
    const slug = i === 0 ? base : `${base}-${randomBytes(2).toString("hex")}`;
    const taken = await prisma.subscriptionPlan.findFirst({
      where: { providerBusinessId, slug, deletedAt: null },
      select: { id: true },
    });
    if (!taken) return slug;
  }
  throw conflict("Could not generate a unique plan slug");
}

async function getOwnedPlan(providerBusinessId: string, planIdOrSlug: string) {
  const plan = await prisma.subscriptionPlan.findFirst({
    where: {
      providerBusinessId,
      deletedAt: null,
      OR: [{ id: planIdOrSlug }, { slug: planIdOrSlug }],
    },
    select: { id: true, slug: true, name: true },
  });
  if (!plan) throw notFound("Subscription plan not found");
  return plan;
}

function resolvePlanFields(input: PlanInput) {
  const durationType = input.durationType as SubscriptionPlanDuration | undefined;
  const mealTypes = input.mealTypes as MealType[] | undefined;
  const serviceDays = input.serviceDays as DayOfWeek[] | undefined;
  const fulfillmentModes = input.fulfillmentModes as FulfillmentMode[] | undefined;

  validatePlanConsistency({
    durationType: input.durationType,
    durationDays: input.durationDays,
    mealsPerDay: input.mealsPerDay,
    mealTypes: input.mealTypes,
    serviceDays: input.serviceDays,
    fulfillmentModes: input.fulfillmentModes,
  });

  return { durationType, mealTypes, serviceDays, fulfillmentModes };
}

export async function listSubscriptionPlans(providerProfileId: string, idOrSlug: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  return prisma.subscriptionPlan.findMany({
    where: { providerBusinessId: business.id, deletedAt: null },
    select: planSelect,
    orderBy: [{ isActive: "desc" }, { createdAt: "desc" }],
  });
}

export async function getSubscriptionPlan(providerProfileId: string, idOrSlug: string, planIdOrSlug: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  await getOwnedPlan(business.id, planIdOrSlug);
  return prisma.subscriptionPlan.findFirstOrThrow({
    where: {
      providerBusinessId: business.id,
      deletedAt: null,
      OR: [{ id: planIdOrSlug }, { slug: planIdOrSlug }],
    },
    select: planSelect,
  });
}

export async function createSubscriptionPlan(providerProfileId: string, idOrSlug: string, body: unknown) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const input = parsePlanInput(body);
  const { durationType, mealTypes, serviceDays, fulfillmentModes } = resolvePlanFields(input);

  const slug = await uniquePlanSlug(business.id, input.name!);
  const totalMeals = computeTotalMeals({
    durationDays: input.durationDays!,
    mealsPerDay: input.mealsPerDay!,
    serviceDays: input.serviceDays!,
  });

  const plan = await prisma.subscriptionPlan.create({
    data: {
      providerBusinessId: business.id,
      slug,
      name: input.name!,
      description: input.description ?? null,
      durationType: durationType!,
      durationDays: input.durationDays!,
      mealsPerDay: input.mealsPerDay!,
      totalMeals,
      mealTypes: mealTypes!,
      serviceDays: serviceDays!,
      fulfillmentModes: fulfillmentModes!,
      price: input.price!,
      currency: input.currency ?? "INR",
      includedServices: input.includedServices ?? [],
      skipMealPolicy: input.skipMealPolicy ?? null,
      pausePolicy: input.pausePolicy ?? null,
      maxSkipsPerWeek: input.maxSkipsPerWeek ?? null,
      maxPauseDays: input.maxPauseDays ?? null,
      isPublished: input.isPublished ?? false,
      isActive: input.isActive ?? true,
      publishedAt: input.isPublished ? new Date() : null,
    },
    select: { id: true },
  });

  return getSubscriptionPlan(providerProfileId, idOrSlug, plan.id);
}

export async function updateSubscriptionPlan(
  providerProfileId: string,
  idOrSlug: string,
  planIdOrSlug: string,
  body: unknown
) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const plan = await getOwnedPlan(business.id, planIdOrSlug);
  const input = parsePlanInput(body, true);
  const { durationType, mealTypes, serviceDays, fulfillmentModes } = resolvePlanFields(input);

  // Re-validate consistency against merged values for partial updates.
  const existing = await prisma.subscriptionPlan.findUniqueOrThrow({
    where: { id: plan.id },
    select: {
      durationType: true,
      durationDays: true,
      mealsPerDay: true,
      mealTypes: true,
      serviceDays: true,
      fulfillmentModes: true,
    },
  });
  const merged = {
    durationType: input.durationType ?? existing.durationType,
    durationDays: input.durationDays ?? existing.durationDays,
    mealsPerDay: input.mealsPerDay ?? existing.mealsPerDay,
    mealTypes: input.mealTypes ?? existing.mealTypes,
    serviceDays: input.serviceDays ?? existing.serviceDays,
    fulfillmentModes: input.fulfillmentModes ?? existing.fulfillmentModes,
  };
  validatePlanConsistency(merged);
  if (merged.mealsPerDay !== merged.mealTypes.length) {
    throw badRequest("mealsPerDay must equal the number of mealTypes");
  }

  const data: Prisma.SubscriptionPlanUncheckedUpdateInput = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.description !== undefined) data.description = input.description;
  if (durationType !== undefined) data.durationType = durationType;
  if (input.durationDays !== undefined) data.durationDays = input.durationDays;
  if (input.mealsPerDay !== undefined) data.mealsPerDay = input.mealsPerDay;
  if (mealTypes !== undefined) data.mealTypes = mealTypes;
  if (serviceDays !== undefined) data.serviceDays = serviceDays;
  if (fulfillmentModes !== undefined) data.fulfillmentModes = fulfillmentModes;
  if (input.price !== undefined) data.price = input.price;
  if (input.currency !== undefined) data.currency = input.currency ?? "INR";
  if (input.includedServices !== undefined) data.includedServices = input.includedServices;
  if (input.skipMealPolicy !== undefined) data.skipMealPolicy = input.skipMealPolicy;
  if (input.pausePolicy !== undefined) data.pausePolicy = input.pausePolicy;
  if (input.maxSkipsPerWeek !== undefined) data.maxSkipsPerWeek = input.maxSkipsPerWeek;
  if (input.maxPauseDays !== undefined) data.maxPauseDays = input.maxPauseDays;
  if (input.isActive !== undefined) data.isActive = input.isActive;
  if (input.isPublished !== undefined) {
    data.isPublished = input.isPublished;
    if (input.isPublished) data.publishedAt = new Date();
  }

  // Recompute totalMeals whenever any contributing field changes.
  if (
    input.durationDays !== undefined ||
    input.mealsPerDay !== undefined ||
    input.serviceDays !== undefined
  ) {
    data.totalMeals = computeTotalMeals({
      durationDays: merged.durationDays,
      mealsPerDay: merged.mealsPerDay,
      serviceDays: merged.serviceDays as string[],
    });
  }

  delete data.slug;
  delete data.providerBusinessId;
  delete data.deletedAt;

  if (Object.keys(data).length === 0) throw badRequest("No supported fields provided");

  await prisma.subscriptionPlan.update({ where: { id: plan.id }, data });
  return getSubscriptionPlan(providerProfileId, idOrSlug, plan.id);
}

export async function setSubscriptionPlanActive(
  providerProfileId: string,
  idOrSlug: string,
  planIdOrSlug: string,
  active: boolean
) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const plan = await getOwnedPlan(business.id, planIdOrSlug);
  await prisma.subscriptionPlan.update({ where: { id: plan.id }, data: { isActive: active } });
  return getSubscriptionPlan(providerProfileId, idOrSlug, plan.id);
}

export async function deleteSubscriptionPlan(providerProfileId: string, idOrSlug: string, planIdOrSlug: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const plan = await getOwnedPlan(business.id, planIdOrSlug);
  const activeSubscriptions = await prisma.subscription.count({
    where: { planId: plan.id, status: { in: ["PENDING", "ACTIVE", "PAUSED"] } },
  });
  if (activeSubscriptions > 0) {
    throw conflict("Cannot delete a plan with active subscriptions; deactivate it instead");
  }
  await prisma.subscriptionPlan.update({
    where: { id: plan.id },
    data: { deletedAt: new Date(), isActive: false, isPublished: false },
  });
  return { ok: true };
}
