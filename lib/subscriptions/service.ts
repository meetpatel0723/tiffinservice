import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { badRequest, conflict, notFound } from "@/lib/auth/errors";
import { isRecord, str } from "@/lib/auth/validation";
import { generateOrderNumber } from "@/lib/customer/cart";
import { parseFulfillmentMode, type AddressSnapshot } from "@/lib/customer/checkout";
import {
  DayOfWeek,
  FulfillmentMode,
  MealType,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  SubscriptionMealFulfillmentStatus,
  SubscriptionPauseStatus,
  SubscriptionScheduleStatus,
  SubscriptionSkipStatus,
  SubscriptionStatus,
  type Prisma,
} from "@/generated/prisma/client";

/**
 * Phase 9 subscription domain service.
 *
 * Payment boundary: subscriptions are created with status PENDING and a
 * Payment row in status PENDING. `activateSubscription` is the single
 * activation boundary — Phase 10 payment verification must call it (or an
 * equivalent gate) before a subscription becomes ACTIVE. Nothing in this
 * module ever marks a subscription or payment as paid.
 */

const DAY_BY_UTC_INDEX: DayOfWeek[] = [
  DayOfWeek.SUNDAY,
  DayOfWeek.MONDAY,
  DayOfWeek.TUESDAY,
  DayOfWeek.WEDNESDAY,
  DayOfWeek.THURSDAY,
  DayOfWeek.FRIDAY,
  DayOfWeek.SATURDAY,
];

const TERMINAL_SUBSCRIPTION_STATUSES = new Set<SubscriptionStatus>([
  SubscriptionStatus.EXPIRED,
  SubscriptionStatus.CANCELLED,
]);

const ACTIVE_SUBSCRIPTION_STATUSES = new Set<SubscriptionStatus>([
  SubscriptionStatus.PENDING,
  SubscriptionStatus.ACTIVE,
  SubscriptionStatus.PAUSED,
]);

export function utcToday(): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

export function addDaysUtc(date: Date, days: number): Date {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

export function diffDaysUtc(a: Date, b: Date): number {
  return Math.round((a.getTime() - b.getTime()) / 86_400_000);
}

export function dayOfWeekOf(date: Date): DayOfWeek {
  return DAY_BY_UTC_INDEX[date.getUTCDay()];
}

export function toDateOnly(value: unknown, field: string): Date {
  const raw = str(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw badRequest(`${field} must be a valid date in YYYY-MM-DD format`);
  }
  const date = new Date(`${raw}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw) {
    throw badRequest(`${field} must be a valid date in YYYY-MM-DD format`);
  }
  return date;
}

export function parseOptionalReason(body: Record<string, unknown>, field = "reason", max = 500) {
  const value = body[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw badRequest(`${field} must be a string`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw badRequest(`${field} must be at most ${max} characters`);
  return trimmed || null;
}

function generatePaymentNumber() {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = randomBytes(3).toString("hex").toUpperCase();
  return `TW-PAY-${stamp}-${rand}`;
}

function isUniqueViolation(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: string }).code === "P2002"
  );
}

const round2 = (value: number) => Math.round(value * 100) / 100;

// ---------------------------------------------------------------------------
// Purchase
// ---------------------------------------------------------------------------

export type SubscriptionPurchaseInput = {
  planId: string;
  startDate: Date;
  fulfillment: FulfillmentMode;
  addressId: string | null;
  idempotencyKey: string | null;
};

export function parseSubscriptionPurchaseInput(body: unknown): SubscriptionPurchaseInput {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const planId = str(body.planId ?? body.planSlug);
  if (!planId) throw badRequest("planId is required");
  const startDate = toDateOnly(body.startDate, "startDate");
  const today = utcToday();
  if (startDate.getTime() < today.getTime()) {
    throw badRequest("startDate cannot be in the past");
  }
  return {
    planId,
    startDate,
    fulfillment: parseFulfillmentMode(body.fulfillment),
    addressId:
      body.addressId === undefined || body.addressId === null
        ? null
        : str(body.addressId) || null,
    idempotencyKey:
      body.idempotencyKey === undefined || body.idempotencyKey === null
        ? null
        : str(body.idempotencyKey).slice(0, 120) || null,
  };
}

async function assertDeliveryServiceArea(
  tx: Prisma.TransactionClient,
  providerBusinessId: string,
  pincode: string
) {
  const configuredAreas = await tx.providerServiceArea.count({
    where: { providerBusinessId, isActive: true },
  });
  if (configuredAreas === 0) return;
  const areas = await tx.providerServiceArea.count({
    where: {
      providerBusinessId,
      isActive: true,
      deliveryAvailable: true,
      location: { pincode },
    },
  });
  if (areas === 0) {
    throw badRequest("Delivery is not available at the selected address");
  }
}

export async function purchaseSubscription(userId: string, body: unknown) {
  const input = parseSubscriptionPurchaseInput(body);

  if (input.idempotencyKey) {
    const existing = await prisma.subscription.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      select: { id: true, customerId: true },
    });
    if (existing) {
      if (existing.customerId !== userId) throw conflict("Idempotency key already used");
      return { subscription: await getSubscriptionDetail(existing.id), duplicate: true };
    }
  }

  const created = await prisma
    .$transaction(async (tx) => {
      const plan = await tx.subscriptionPlan.findFirst({
        where: {
          deletedAt: null,
          isPublished: true,
          isActive: true,
          OR: [{ id: input.planId }, { slug: input.planId }],
        },
        include: {
          providerBusiness: {
            select: {
              id: true,
              status: true,
              isPublished: true,
              deletedAt: true,
              deliveryMode: true,
            },
          },
        },
      });
      if (!plan) throw notFound("Subscription plan not found");

      const business = plan.providerBusiness;
      if (business.deletedAt !== null || business.status !== "APPROVED" || !business.isPublished) {
        throw badRequest("Provider is not accepting subscriptions");
      }
      if (!plan.fulfillmentModes.includes(input.fulfillment)) {
        throw badRequest(`Plan does not support ${input.fulfillment.toLowerCase()} fulfillment`);
      }
      if (input.fulfillment === FulfillmentMode.DELIVERY && business.deliveryMode === "PICKUP") {
        throw badRequest("Provider does not offer delivery");
      }
      if (input.fulfillment === FulfillmentMode.PICKUP && business.deliveryMode === "DELIVERY") {
        throw badRequest("Provider does not offer pickup");
      }

      let address: AddressSnapshot | null = null;
      if (input.fulfillment === FulfillmentMode.DELIVERY) {
        if (!input.addressId) throw badRequest("addressId is required for delivery subscriptions");
        const row = await tx.address.findFirst({
          where: { id: input.addressId, userId },
          select: {
            id: true,
            label: true,
            line1: true,
            line2: true,
            city: true,
            state: true,
            pincode: true,
            phone: true,
            country: true,
          },
        });
        if (!row) throw notFound("Address not found");
        address = row;
        await assertDeliveryServiceArea(tx, business.id, row.pincode);
      }

      const planPrice = Number(plan.price);
      const planTotalMeals = plan.totalMeals > 0 ? plan.totalMeals : 1;
      const pricePerMeal = round2(planPrice / planTotalMeals);
      const totalAmount = round2(planPrice);

      let subscription;
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          subscription = await tx.subscription.create({
            data: {
              customerId: userId,
              providerBusinessId: business.id,
              planId: plan.id,
              status: SubscriptionStatus.PENDING,
              startDate: input.startDate,
              fulfillment: input.fulfillment,
              addressId: address?.id ?? null,
              addressSnapshot: address ? (address as unknown as Prisma.InputJsonValue) : undefined,
              idempotencyKey: input.idempotencyKey,
              planName: plan.name,
              planDescription: plan.description,
              planDurationType: plan.durationType,
              planDurationDays: plan.durationDays,
              planMealsPerDay: plan.mealsPerDay,
              planDaysPerWeek: plan.serviceDays.length,
              planTotalMeals: plan.totalMeals,
              planMealTypes: plan.mealTypes,
              planServiceDays: plan.serviceDays,
              planFulfillmentModes: plan.fulfillmentModes,
              planSkipMealPolicy: plan.skipMealPolicy,
              planPausePolicy: plan.pausePolicy,
              planMaxSkipsPerWeek: plan.maxSkipsPerWeek,
              planMaxPauseDays: plan.maxPauseDays,
              planPrice,
              pricePerMeal,
              totalAmount,
              currency: plan.currency,
              nextServiceDate: input.startDate,
            },
            select: { id: true },
          });
          break;
        } catch (error) {
          if (isUniqueViolation(error) && input.idempotencyKey && attempt < 4) {
            const existing = await tx.subscription.findUnique({
              where: { idempotencyKey: input.idempotencyKey },
              select: { id: true, customerId: true },
            });
            if (existing?.customerId === userId) {
              return { id: existing.id, duplicate: true as const };
            }
            throw conflict("Idempotency key already used");
          }
          if (isUniqueViolation(error) && attempt < 4) continue;
          throw error;
        }
      }
      if (!subscription) throw conflict("Could not create subscription");
      if ("duplicate" in subscription) return subscription;

      // Pending payment placeholder. Phase 10 payment integration will attach
      // a gateway and mark this PAID; nothing here collects or confirms money.
      await tx.payment.create({
        data: {
          paymentNumber: generatePaymentNumber(),
          customerId: userId,
          providerBusinessId: business.id,
          subscriptionId: subscription.id,
          amount: totalAmount,
          currency: plan.currency,
          method: PaymentMethod.OTHER,
          status: PaymentStatus.PENDING,
          metadata: { kind: "subscription", planId: plan.id },
        },
      });

      return { id: subscription.id, duplicate: false as const };
    })
    .catch(async (error) => {
      if (input.idempotencyKey && isUniqueViolation(error)) {
        const existing = await prisma.subscription.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          select: { id: true, customerId: true },
        });
        if (existing && existing.customerId === userId) {
          return { id: existing.id, duplicate: true as const };
        }
      }
      throw error;
    });

  if (typeof created === "object" && created !== null && "duplicate" in created && created.duplicate) {
    return { subscription: await getSubscriptionDetail(created.id), duplicate: true };
  }
  return {
    subscription: await getSubscriptionDetail((created as { id: string }).id),
    duplicate: false,
  };
}

// ---------------------------------------------------------------------------
// Activation & scheduling
// ---------------------------------------------------------------------------

const subscriptionScheduleSelect = {
  id: true,
  customerId: true,
  providerBusinessId: true,
  planId: true,
  status: true,
  startDate: true,
  endDate: true,
  fulfillment: true,
  addressId: true,
  addressSnapshot: true,
  planName: true,
  planDurationDays: true,
  planMealTypes: true,
  planServiceDays: true,
  planMaxSkipsPerWeek: true,
  planMaxPauseDays: true,
  currency: true,
  completedMeals: true,
  skippedMeals: true,
  pausedDays: true,
  nextServiceDate: true,
} as const;

type ScheduledSubscription = Prisma.SubscriptionGetPayload<{
  select: typeof subscriptionScheduleSelect;
}>;

async function loadActivePauses(tx: Prisma.TransactionClient, subscriptionId: string) {
  return tx.subscriptionPause.findMany({
    where: { subscriptionId, status: SubscriptionPauseStatus.ACTIVE },
    select: { id: true, startDate: true, endDate: true },
  });
}

function isWithinPauses(date: Date, pauses: { startDate: Date; endDate: Date }[]) {
  return pauses.some(
    (pause) => date.getTime() >= pause.startDate.getTime() && date.getTime() <= pause.endDate.getTime()
  );
}

async function loadUnavailableSlots(
  tx: Prisma.TransactionClient,
  providerBusinessId: string,
  startDate: Date,
  endDate: Date
) {
  const rows = await tx.providerUnavailableDate.findMany({
    where: {
      providerBusinessId,
      date: { gte: startDate, lte: endDate },
    },
    select: { date: true, mealType: true },
  });
  const set = new Set<string>();
  for (const row of rows) {
    const key = row.date.toISOString().slice(0, 10);
    set.add(`${key}|*`);
    if (row.mealType) set.add(`${key}|${row.mealType}`);
  }
  return set;
}

async function loadServiceTimes(tx: Prisma.TransactionClient, providerBusinessId: string) {
  const hours = await tx.businessHours.findMany({
    where: { providerBusinessId },
    select: {
      dayOfWeek: true,
      breakfastStart: true,
      lunchStart: true,
      dinnerStart: true,
    },
  });
  const map = new Map<string, Record<MealType, string | null>>();
  for (const entry of hours) {
    const times = {
      [MealType.BREAKFAST]: entry.breakfastStart,
      [MealType.LUNCH]: entry.lunchStart,
      [MealType.SNACK]: null,
      [MealType.DINNER]: entry.dinnerStart,
    } as Record<MealType, string | null>;
    map.set(entry.dayOfWeek, times);
  }
  return map;
}

/**
 * Idempotently (re)generates SubscriptionMeal rows for a subscription's full
 * window. Safe to call repeatedly: the (subscriptionId, serviceDate, mealType)
 * unique constraint plus skipDuplicates make retries no-ops. Meals inside an
 * ACTIVE pause window are created with scheduleStatus PAUSED; slots blocked by
 * provider unavailable dates are not generated at all.
 */
export async function generateSubscriptionMeals(
  tx: Prisma.TransactionClient,
  subscription: ScheduledSubscription
) {
  if (subscription.status !== SubscriptionStatus.ACTIVE && subscription.status !== SubscriptionStatus.PAUSED) {
    return { created: 0 };
  }
  const startDate = subscription.startDate;
  const endDate = subscription.endDate ?? addDaysUtc(startDate, subscription.planDurationDays - 1);
  if (!endDate || endDate.getTime() < startDate.getTime()) return { created: 0 };

  const [pauses, unavailable, serviceTimes] = await Promise.all([
    loadActivePauses(tx, subscription.id),
    loadUnavailableSlots(tx, subscription.providerBusinessId, startDate, endDate),
    loadServiceTimes(tx, subscription.providerBusinessId),
  ]);

  const rows: Prisma.SubscriptionMealCreateManyInput[] = [];
  for (let date = new Date(startDate); date.getTime() <= endDate.getTime(); date = addDaysUtc(date, 1)) {
    const day = dayOfWeekOf(date);
    if (!subscription.planServiceDays.includes(day)) continue;
    const paused = isWithinPauses(date, pauses);
    const dayKey = date.toISOString().slice(0, 10);
    const times = serviceTimes.get(day) ?? null;
    for (const mealType of subscription.planMealTypes) {
      if (unavailable.has(`${dayKey}|*`) || unavailable.has(`${dayKey}|${mealType}`)) continue;
      rows.push({
        subscriptionId: subscription.id,
        serviceDate: new Date(date),
        mealType,
        scheduleStatus: paused
          ? SubscriptionScheduleStatus.PAUSED
          : SubscriptionScheduleStatus.SCHEDULED,
        pauseReason: paused ? "Subscription paused" : null,
        serviceTime: times?.[mealType] ?? null,
      });
    }
  }

  if (rows.length === 0) return { created: 0 };
  const result = await tx.subscriptionMeal.createMany({
    data: rows,
    skipDuplicates: true,
  });
  return { created: result.count };
}

async function recomputeNextServiceDate(tx: Prisma.TransactionClient, subscriptionId: string) {
  const today = utcToday();
  const next = await tx.subscriptionMeal.findFirst({
    where: {
      subscriptionId,
      scheduleStatus: SubscriptionScheduleStatus.SCHEDULED,
      serviceDate: { gte: today },
    },
    orderBy: { serviceDate: "asc" },
    select: { serviceDate: true },
  });
  await tx.subscription.update({
    where: { id: subscriptionId },
    data: { nextServiceDate: next?.serviceDate ?? null },
  });
}

/**
         * Activation boundary. Called by the internal job endpoint, admin flows,
 * and (in Phase 10) by payment verification. Transitions PENDING → ACTIVE,
 * computes the end date from the plan snapshot, and generates the meal
 * schedule. Idempotent for already-ACTIVE subscriptions.
 */
export async function activateSubscription(subscriptionId: string) {
  return prisma.$transaction(async (tx) => {
    const sub = await tx.subscription.findUnique({
      where: { id: subscriptionId },
      select: subscriptionScheduleSelect,
    });
    if (!sub) throw notFound("Subscription not found");
    if (sub.status === SubscriptionStatus.ACTIVE) {
      await generateSubscriptionMeals(tx, sub);
      await recomputeNextServiceDate(tx, sub.id);
      return { id: sub.id, status: sub.status, activated: false };
    }
    if (sub.status !== SubscriptionStatus.PENDING) {
      throw conflict(`Cannot activate subscription in status ${sub.status}`);
    }

    const endDate = addDaysUtc(sub.startDate, sub.planDurationDays - 1);
    const updated = await tx.subscription.update({
      where: { id: sub.id },
      data: { status: SubscriptionStatus.ACTIVE, endDate },
      select: subscriptionScheduleSelect,
    });
    await generateSubscriptionMeals(tx, updated);
    await recomputeNextServiceDate(tx, sub.id);
    return { id: sub.id, status: SubscriptionStatus.ACTIVE, activated: true };
  });
}

// ---------------------------------------------------------------------------
// Meal reads
// ---------------------------------------------------------------------------

const mealSelect = {
  id: true,
  serviceDate: true,
  mealType: true,
  scheduleStatus: true,
  fulfillmentStatus: true,
  serviceTime: true,
  skipReason: true,
  pauseReason: true,
  createdAt: true,
  updatedAt: true,
  orderItem: {
    select: {
      id: true,
      order: {
        select: { id: true, orderNumber: true, status: true, fulfillment: true, total: true },
      },
    },
  },
} as const;

export async function listSubscriptionMeals(subscriptionId: string, options?: { upcomingOnly?: boolean }) {
  const where: Prisma.SubscriptionMealWhereInput = { subscriptionId };
  if (options?.upcomingOnly) {
    where.serviceDate = { gte: utcToday() };
  }
  return prisma.subscriptionMeal.findMany({
    where,
    orderBy: [{ serviceDate: "asc" }, { mealType: "asc" }],
    take: 500,
    select: mealSelect,
  });
}

// ---------------------------------------------------------------------------
// Fulfillment: SubscriptionMeal -> Order
// ---------------------------------------------------------------------------

const ORDER_STATUS_TO_MEAL_STATUS: Record<OrderStatus, SubscriptionMealFulfillmentStatus> = {
  [OrderStatus.PLACED]: SubscriptionMealFulfillmentStatus.PENDING,
  [OrderStatus.CONFIRMED]: SubscriptionMealFulfillmentStatus.CONFIRMED,
  [OrderStatus.PREPARING]: SubscriptionMealFulfillmentStatus.PREPARING,
  [OrderStatus.READY]: SubscriptionMealFulfillmentStatus.READY,
  [OrderStatus.OUT_FOR_DELIVERY]: SubscriptionMealFulfillmentStatus.OUT_FOR_DELIVERY,
  [OrderStatus.DELIVERED]: SubscriptionMealFulfillmentStatus.DELIVERED,
  [OrderStatus.CANCELLED]: SubscriptionMealFulfillmentStatus.CANCELLED,
  [OrderStatus.REFUNDED]: SubscriptionMealFulfillmentStatus.REFUNDED,
};

/**
 * Keeps SubscriptionMeal.fulfillmentStatus in sync with the linked order's
 * lifecycle. Called after provider/admin order status transitions.
 */
export async function syncSubscriptionMealsForOrder(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      status: true,
      items: {
        where: { subscriptionMealId: { not: null } },
        select: { subscriptionMealId: true },
      },
    },
  });
  if (!order || order.items.length === 0) return { updated: 0 };

  const target = ORDER_STATUS_TO_MEAL_STATUS[order.status];
  let updated = 0;
  for (const item of order.items) {
    if (!item.subscriptionMealId) continue;
    const meal = await prisma.subscriptionMeal.findUnique({
      where: { id: item.subscriptionMealId },
      select: { id: true, fulfillmentStatus: true, subscriptionId: true },
    });
    if (!meal || meal.fulfillmentStatus === target) continue;
    await prisma.subscriptionMeal.update({
      where: { id: meal.id },
      data: { fulfillmentStatus: target },
    });
    updated += 1;
    if (target === SubscriptionMealFulfillmentStatus.DELIVERED && meal.fulfillmentStatus !== SubscriptionMealFulfillmentStatus.DELIVERED) {
      await prisma.subscription.update({
        where: { id: meal.subscriptionId },
        data: { completedMeals: { increment: 1 } },
      });
    }
  }
  return { updated };
}

type DbClient = Prisma.TransactionClient | typeof prisma;

async function providerCurrentlyUnavailable(
  tx: DbClient,
  providerBusinessId: string,
  serviceDate: Date,
  mealType: MealType
) {
  const row = await tx.providerUnavailableDate.findFirst({
    where: {
      providerBusinessId,
      date: serviceDate,
      OR: [{ mealType: null }, { mealType }],
    },
    select: { id: true },
  });
  return row !== null;
}

/**
 * Creates fulfillment Orders for due scheduled meals of one subscription.
 * Orders carry subscriptionId, zero totals (the subscription price already
 * covers the meals — customers are never charged again), and an idempotency
 * key plus the unique OrderItem.subscriptionMealId link to prevent
 * duplicates.
 */
export async function fulfillSubscriptionMeals(subscriptionId: string) {
  const today = utcToday();
  const sub = await prisma.subscription.findUnique({
    where: { id: subscriptionId },
    select: {
      id: true,
      customerId: true,
      providerBusinessId: true,
      status: true,
      fulfillment: true,
      addressId: true,
      addressSnapshot: true,
      planName: true,
      currency: true,
      providerBusiness: {
        select: { prepTimeMinutes: true, avgDeliveryTimeMinutes: true },
      },
    },
  });
  if (!sub || sub.status !== SubscriptionStatus.ACTIVE) return { created: 0 };

  const candidates = await prisma.subscriptionMeal.findMany({
    where: {
      subscriptionId: sub.id,
      scheduleStatus: SubscriptionScheduleStatus.SCHEDULED,
      fulfillmentStatus: SubscriptionMealFulfillmentStatus.PENDING,
      serviceDate: { lte: today },
    },
    orderBy: [{ serviceDate: "asc" }, { mealType: "asc" }],
    include: { orderItem: { select: { id: true } } },
  });

  const pauses = await loadActivePauses(prisma, sub.id);
  let created = 0;

  for (const meal of candidates) {
    if (meal.orderItem) continue;
    if (isWithinPauses(meal.serviceDate, pauses)) continue;
    if (await providerCurrentlyUnavailable(prisma, sub.providerBusinessId, meal.serviceDate, meal.mealType)) {
      continue;
    }

    const addressSnapshot =
      sub.addressSnapshot && typeof sub.addressSnapshot === "object"
        ? (sub.addressSnapshot as Prisma.InputJsonValue)
        : undefined;

    const estimatedReadyAt = new Date(
      Date.now() +
        (sub.providerBusiness.prepTimeMinutes +
          (sub.fulfillment === FulfillmentMode.DELIVERY
            ? sub.providerBusiness.avgDeliveryTimeMinutes
            : 0)) *
          60_000
    );

    // Each order is created in its own transaction so a concurrent run losing
    // the unique-constraint race only skips that meal, not the whole batch.
    // Retrying wraps the whole transaction because Postgres aborts a
    // transaction on the first failed statement.
    const idempotencyKey = `submeal-${meal.id}`;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await prisma.$transaction((tx) =>
          tx.order.create({
            data: {
              orderNumber: generateOrderNumber(),
              idempotencyKey,
              customerId: sub.customerId,
              providerBusinessId: sub.providerBusinessId,
              subscriptionId: sub.id,
              fulfillment: sub.fulfillment,
              status: OrderStatus.PLACED,
              serviceDate: meal.serviceDate,
              serviceTime: meal.serviceTime,
              addressId: sub.addressId,
              addressSnapshot,
              subtotal: 0,
              deliveryFee: 0,
              tax: 0,
              discountAmount: 0,
              total: 0,
              currency: sub.currency,
              specialInstructions: `Subscription meal: ${sub.planName}`,
              estimatedReadyAt,
              items: {
                create: [
                  {
                    subscriptionMealId: meal.id,
                    name: `${sub.planName} — ${meal.mealType.toLowerCase()} meal`,
                    unitPrice: 0,
                    quantity: 1,
                    mealType: meal.mealType,
                    serviceDate: meal.serviceDate,
                    sortOrder: 0,
                  },
                ],
              },
              statusHistory: {
                create: {
                  status: OrderStatus.PLACED,
                  note: "Auto-generated from subscription",
                },
              },
            },
          })
        );
        created += 1;
        break;
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        // If the idempotency key now resolves, a concurrent run already
        // fulfilled this meal — treat it as done. Otherwise it was an
        // orderNumber collision; retry with a fresh number.
        const existing = await prisma.order.findUnique({
          where: { idempotencyKey },
          select: { id: true },
        });
        if (existing) break;
        if (attempt === 2) throw error;
      }
    }
  }
  return { created };
}

async function subscriptionsNeedingFulfillment() {
  const today = utcToday();
  const rows = await prisma.subscription.findMany({
    where: {
      status: SubscriptionStatus.ACTIVE,
      meals: {
        some: {
          scheduleStatus: SubscriptionScheduleStatus.SCHEDULED,
          fulfillmentStatus: SubscriptionMealFulfillmentStatus.PENDING,
          serviceDate: { lte: today },
        },
      },
    },
    select: { id: true },
    take: 200,
  });
  return rows.map((row) => row.id);
}

// ---------------------------------------------------------------------------
// Skip
// ---------------------------------------------------------------------------

export async function skipSubscriptionMeal(
  userId: string,
  subscriptionId: string,
  body: unknown
) {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const serviceDate = toDateOnly(body.serviceDate, "serviceDate");
  const mealTypeValue = str(body.mealType).toUpperCase();
  if (!Object.values(MealType).includes(mealTypeValue as MealType)) {
    throw badRequest(`mealType must be one of: ${Object.values(MealType).join(", ")}`);
  }
  const mealType = mealTypeValue as MealType;
  const reason = parseOptionalReason(body, "reason", 500);

  // Cutoff assumption: a meal can only be skipped before its service day
  // begins (UTC). Same-day and past meals are not skippable.
  if (serviceDate.getTime() <= utcToday().getTime()) {
    throw badRequest("Only future meals can be skipped");
  }

  const sub = await prisma.subscription.findUnique({
    where: { id: subscriptionId },
    select: {
      id: true,
      customerId: true,
      status: true,
      planMaxSkipsPerWeek: true,
    },
  });
  if (!sub || sub.customerId !== userId) throw notFound("Subscription not found");
  if (sub.status !== SubscriptionStatus.ACTIVE && sub.status !== SubscriptionStatus.PAUSED) {
    throw badRequest(`Subscription in status ${sub.status} cannot skip meals`);
  }

  const meal = await prisma.subscriptionMeal.findUnique({
    where: {
      subscriptionId_serviceDate_mealType: {
        subscriptionId: sub.id,
        serviceDate,
        mealType,
      },
    },
    select: {
      id: true,
      scheduleStatus: true,
      fulfillmentStatus: true,
      orderItem: { select: { id: true } },
    },
  });
  if (!meal) throw notFound("Scheduled meal not found");
  if (meal.scheduleStatus === SubscriptionScheduleStatus.SKIPPED) {
    throw conflict("Meal is already skipped");
  }
  if (meal.scheduleStatus !== SubscriptionScheduleStatus.SCHEDULED) {
    throw badRequest("Meal is not eligible for skipping");
  }
  if (meal.fulfillmentStatus !== SubscriptionMealFulfillmentStatus.PENDING || meal.orderItem) {
    throw badRequest("Meal is already being prepared or fulfilled");
  }

  if (sub.planMaxSkipsPerWeek !== null) {
    const windowStart = addDaysUtc(serviceDate, -6);
    const recentSkips = await prisma.subscriptionSkip.count({
      where: {
        subscriptionId: sub.id,
        status: SubscriptionSkipStatus.ACTIVE,
        serviceDate: { gte: windowStart, lte: serviceDate },
      },
    });
    if (recentSkips >= sub.planMaxSkipsPerWeek) {
      throw badRequest(`Plan allows at most ${sub.planMaxSkipsPerWeek} skips per week`);
    }
  }

  return prisma.$transaction(async (tx) => {
    try {
      await tx.subscriptionSkip.create({
        data: {
          subscriptionId: sub.id,
          subscriptionMealId: meal.id,
          serviceDate,
          mealType,
          reason,
          status: SubscriptionSkipStatus.ACTIVE,
          requestedById: userId,
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw conflict("Meal is already skipped");
      throw error;
    }
    await tx.subscriptionMeal.update({
      where: { id: meal.id },
      data: {
        scheduleStatus: SubscriptionScheduleStatus.SKIPPED,
        skipReason: reason,
      },
    });
    await tx.subscription.update({
      where: { id: sub.id },
      data: { skippedMeals: { increment: 1 } },
    });
    return { ok: true, serviceDate, mealType };
  });
}

// ---------------------------------------------------------------------------
// Pause / resume
// ---------------------------------------------------------------------------

async function resyncMealScheduleStates(
  tx: Prisma.TransactionClient,
  subscription: ScheduledSubscription
) {
  const endDate = subscription.endDate;
  const pauses = await loadActivePauses(tx, subscription.id);
  const meals = await tx.subscriptionMeal.findMany({
    where: {
      subscriptionId: subscription.id,
      scheduleStatus: { in: [SubscriptionScheduleStatus.SCHEDULED, SubscriptionScheduleStatus.PAUSED] },
    },
    select: { id: true, serviceDate: true, scheduleStatus: true },
  });
  for (const meal of meals) {
    let desired: SubscriptionScheduleStatus;
    if (endDate && meal.serviceDate.getTime() > endDate.getTime()) {
      desired = SubscriptionScheduleStatus.CANCELLED;
    } else if (isWithinPauses(meal.serviceDate, pauses)) {
      desired = SubscriptionScheduleStatus.PAUSED;
    } else {
      desired = SubscriptionScheduleStatus.SCHEDULED;
    }
    if (meal.scheduleStatus !== desired) {
      await tx.subscriptionMeal.update({
        where: { id: meal.id },
        data: {
          scheduleStatus: desired,
          pauseReason: desired === SubscriptionScheduleStatus.PAUSED ? "Subscription paused" : null,
        },
      });
    }
  }
}

export async function pauseSubscription(
  userId: string,
  subscriptionId: string,
  body: unknown
) {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const startDate = toDateOnly(body.startDate, "startDate");
  const endDate = toDateOnly(body.endDate, "endDate");
  const reason = parseOptionalReason(body, "reason", 500);

  const today = utcToday();
  if (startDate.getTime() < today.getTime()) {
    throw badRequest("Pause startDate cannot be in the past");
  }
  if (endDate.getTime() < startDate.getTime()) {
    throw badRequest("Pause endDate must be on or after startDate");
  }

  const sub = await prisma.subscription.findUnique({
    where: { id: subscriptionId },
    select: {
      id: true,
      customerId: true,
      status: true,
      startDate: true,
      endDate: true,
      pausedDays: true,
      planMaxPauseDays: true,
    },
  });
  if (!sub || sub.customerId !== userId) throw notFound("Subscription not found");
  if (sub.status !== SubscriptionStatus.ACTIVE) {
    throw badRequest(`Subscription in status ${sub.status} cannot be paused`);
  }
  if (!sub.endDate || startDate.getTime() > sub.endDate.getTime()) {
    throw badRequest("Pause startDate is after the subscription end date");
  }
  if (endDate.getTime() > sub.endDate.getTime()) {
    throw badRequest("Pause endDate cannot exceed the subscription end date");
  }

  const pauseDays = diffDaysUtc(endDate, startDate) + 1;
  if (sub.planMaxPauseDays !== null && sub.pausedDays + pauseDays > sub.planMaxPauseDays) {
    throw badRequest(
      `Plan allows at most ${sub.planMaxPauseDays} paused days in total`
    );
  }

  const overlapping = await prisma.subscriptionPause.findFirst({
    where: {
      subscriptionId: sub.id,
      status: SubscriptionPauseStatus.ACTIVE,
      startDate: { lte: endDate },
      endDate: { gte: startDate },
    },
    select: { id: true },
  });
  if (overlapping) throw conflict("Pause period overlaps an existing pause");

  const pause = await prisma.$transaction(async (tx) => {
    const created = await tx.subscriptionPause.create({
      data: {
        subscriptionId: sub.id,
        startDate,
        endDate,
        reason,
        status: SubscriptionPauseStatus.ACTIVE,
        requestedById: userId,
      },
      select: { id: true },
    });

    // Extend the subscription window by the pause length so customers do not
    // lose paid days, and track cumulative paused days.
    const newEndDate = sub.endDate ? addDaysUtc(sub.endDate, pauseDays) : sub.endDate;
    await tx.subscription.update({
      where: { id: sub.id },
      data: {
        pausedDays: { increment: pauseDays },
        ...(newEndDate ? { endDate: newEndDate } : {}),
        status: startDate.getTime() <= today.getTime() ? SubscriptionStatus.PAUSED : sub.status,
      },
    });

    const fresh = await tx.subscription.findUniqueOrThrow({
      where: { id: sub.id },
      select: subscriptionScheduleSelect,
    });
    await resyncMealScheduleStates(tx, fresh);
    await recomputeNextServiceDate(tx, sub.id);
    return created;
  });
  return { pause, subscription: await getSubscriptionDetail(sub.id) };
}

export async function resumeSubscription(
  userId: string,
  subscriptionId: string
) {
  const sub = await prisma.subscription.findUnique({
    where: { id: subscriptionId },
    select: {
      id: true,
      customerId: true,
      status: true,
      startDate: true,
      endDate: true,
      pausedDays: true,
    },
  });
  if (!sub || sub.customerId !== userId) throw notFound("Subscription not found");
  if (sub.status !== SubscriptionStatus.ACTIVE && sub.status !== SubscriptionStatus.PAUSED) {
    throw badRequest(`Subscription in status ${sub.status} cannot be resumed`);
  }

  const pause = await prisma.subscriptionPause.findFirst({
    where: { subscriptionId: sub.id, status: SubscriptionPauseStatus.ACTIVE },
    orderBy: { startDate: "asc" },
  });
  if (!pause) throw badRequest("No active pause to resume");

  const today = utcToday();
  const pauseTookEffect = pause.startDate.getTime() <= today.getTime();

  await prisma.$transaction(async (tx) => {
    let shrinkDays = diffDaysUtc(pause.endDate, pause.startDate) + 1;
    let newPauseEnd = pause.endDate;
    let pauseStatus: SubscriptionPauseStatus = SubscriptionPauseStatus.COMPLETED;

    if (!pauseTookEffect) {
      // Pause had not started yet — cancel it entirely and restore the window.
      pauseStatus = SubscriptionPauseStatus.CANCELLED;
    } else {
      // Pause is (or was) in effect: it ends yesterday at the latest. Days
      // between the effective end and the original end are returned to the
      // customer by shrinking the extended end date.
      const effectiveEnd = addDaysUtc(today, -1);
      newPauseEnd = effectiveEnd.getTime() < pause.startDate.getTime()
        ? addDaysUtc(pause.startDate, -1)
        : effectiveEnd;
      shrinkDays = Math.max(0, diffDaysUtc(pause.endDate, newPauseEnd));
    }

    await tx.subscriptionPause.update({
      where: { id: pause.id },
      data: { status: pauseStatus, endDate: pauseStatus === SubscriptionPauseStatus.COMPLETED ? newPauseEnd : pause.endDate },
    });

    const newEndDate = sub.endDate ? addDaysUtc(sub.endDate, -shrinkDays) : sub.endDate;
    const pausedDays = Math.max(0, sub.pausedDays - shrinkDays);

    // Reactivate unless another ACTIVE pause still covers today.
    const remaining = await tx.subscriptionPause.findMany({
      where: {
        subscriptionId: sub.id,
        status: SubscriptionPauseStatus.ACTIVE,
        startDate: { lte: today },
        endDate: { gte: today },
      },
      select: { id: true },
    });

    await tx.subscription.update({
      where: { id: sub.id },
      data: {
        pausedDays,
        ...(newEndDate ? { endDate: newEndDate } : {}),
        status:
          sub.status === SubscriptionStatus.PAUSED && remaining.length === 0
            ? SubscriptionStatus.ACTIVE
            : sub.status,
      },
    });

    const fresh = await tx.subscription.findUniqueOrThrow({
      where: { id: sub.id },
      select: subscriptionScheduleSelect,
    });
    await resyncMealScheduleStates(tx, fresh);
    await recomputeNextServiceDate(tx, sub.id);
  });
  return { subscription: await getSubscriptionDetail(sub.id) };
}

// ---------------------------------------------------------------------------
// Cancellation & expiration
// ---------------------------------------------------------------------------

/**
 * Shared side effects for terminal subscription states: cancels future
 * scheduled/paused meals, active pauses, and pending payments. Historical
 * meals, skips and orders are preserved.
 */
export async function applyTerminalSubscriptionState(
  tx: Prisma.TransactionClient,
  subscriptionId: string
) {
  const today = utcToday();
  await tx.subscriptionMeal.updateMany({
    where: {
      subscriptionId,
      scheduleStatus: { in: [SubscriptionScheduleStatus.SCHEDULED, SubscriptionScheduleStatus.PAUSED] },
      serviceDate: { gte: today },
    },
    data: { scheduleStatus: SubscriptionScheduleStatus.CANCELLED },
  });
  await tx.subscriptionPause.updateMany({
    where: { subscriptionId, status: SubscriptionPauseStatus.ACTIVE },
    data: { status: SubscriptionPauseStatus.CANCELLED },
  });
  await tx.payment.updateMany({
    where: { subscriptionId, status: PaymentStatus.PENDING },
    data: { status: PaymentStatus.CANCELLED },
  });
}

export async function cancelSubscription(
  userId: string,
  subscriptionId: string,
  body: unknown
) {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const reason = parseOptionalReason(body, "reason", 500);
  if (!reason) throw badRequest("A cancellation reason is required");

  const sub = await prisma.subscription.findUnique({
    where: { id: subscriptionId },
    select: { id: true, customerId: true, status: true },
  });
  if (!sub || sub.customerId !== userId) throw notFound("Subscription not found");
  // Idempotent: cancelling an already-cancelled subscription returns it as-is.
  if (sub.status === SubscriptionStatus.CANCELLED) {
    return { subscription: await getSubscriptionDetail(sub.id), cancelled: false };
  }
  if (!ACTIVE_SUBSCRIPTION_STATUSES.has(sub.status)) {
    throw badRequest(`Subscription in status ${sub.status} cannot be cancelled`);
  }

  await prisma.$transaction(async (tx) => {
    const updated = await tx.subscription.updateMany({
      where: {
        id: sub.id,
        status: { in: [SubscriptionStatus.PENDING, SubscriptionStatus.ACTIVE, SubscriptionStatus.PAUSED] },
      },
      data: {
        status: SubscriptionStatus.CANCELLED,
        cancelledAt: new Date(),
        cancellationReason: reason,
      },
    });
    if (updated.count !== 1) throw conflict("Subscription status changed; cancellation rejected");
    await applyTerminalSubscriptionState(tx, sub.id);
  });
  return { subscription: await getSubscriptionDetail(sub.id), cancelled: true };
}

/**
 * Lifecycle sweep for the internal job: completes elapsed pauses, flips
 * subscription pause state, expires ended subscriptions, generates missing
 * meals, and creates due fulfillment orders. Safe to run repeatedly.
 */
export async function processSubscriptionLifecycle() {
  const today = utcToday();
  const result = {
    pausesCompleted: 0,
    reactivated: 0,
    paused: 0,
    expired: 0,
    mealsGenerated: 0,
    ordersCreated: 0,
  };

  await prisma.$transaction(async (tx) => {
    const elapsed = await tx.subscriptionPause.updateMany({
      where: { status: SubscriptionPauseStatus.ACTIVE, endDate: { lt: today } },
      data: { status: SubscriptionPauseStatus.COMPLETED },
    });
    result.pausesCompleted = elapsed.count;
  });

  // Flip PAUSED -> ACTIVE where no active pause covers today, and
  // ACTIVE -> PAUSED where one does. Pause windows are loaded once and
  // evaluated in memory to keep the sweep to a constant number of queries.
  const activePauses = await prisma.subscriptionPause.findMany({
    where: {
      status: SubscriptionPauseStatus.ACTIVE,
      startDate: { lte: today },
      endDate: { gte: today },
    },
    select: { subscriptionId: true },
  });
  const coveringToday = new Set(activePauses.map((pause) => pause.subscriptionId));

  const [pausedSubs, statusRows] = await Promise.all([
    prisma.subscription.findMany({
      where: { status: SubscriptionStatus.PAUSED },
      select: { id: true },
      take: 500,
    }),
    prisma.subscription.findMany({
      where: { status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.PAUSED] } },
      select: { id: true, status: true },
      take: 500,
    }),
  ]);

  const toReactivate = pausedSubs.map((s) => s.id).filter((id) => !coveringToday.has(id));
  if (toReactivate.length > 0) {
    const res = await prisma.subscription.updateMany({
      where: { id: { in: toReactivate }, status: SubscriptionStatus.PAUSED },
      data: { status: SubscriptionStatus.ACTIVE },
    });
    result.reactivated = res.count;
  }

  const toPause = statusRows
    .filter((s) => s.status === SubscriptionStatus.ACTIVE && coveringToday.has(s.id))
    .map((s) => s.id);
  if (toPause.length > 0) {
    const res = await prisma.subscription.updateMany({
      where: { id: { in: toPause }, status: SubscriptionStatus.ACTIVE },
      data: { status: SubscriptionStatus.PAUSED },
    });
    result.paused = res.count;
  }

  // Expire subscriptions whose window has ended.
  const expiring = await prisma.subscription.findMany({
    where: {
      status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.PAUSED] },
      endDate: { lt: today },
    },
    select: { id: true },
    take: 500,
  });
  for (const { id } of expiring) {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.subscription.updateMany({
        where: { id, status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.PAUSED] } },
        data: { status: SubscriptionStatus.EXPIRED },
      });
      if (updated.count === 1) {
        await applyTerminalSubscriptionState(tx, id);
        result.expired += 1;
      }
    });
  }

  // Generate any missing meals for live subscriptions (catch-up after
  // activation, resume, or provider plan edits).
  const liveSubs = await prisma.subscription.findMany({
    where: { status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.PAUSED] } },
    select: subscriptionScheduleSelect,
    take: 500,
  });
  for (const sub of liveSubs) {
    const generated = await prisma.$transaction((tx) => generateSubscriptionMeals(tx, sub));
    result.mealsGenerated += generated.created;
  }

  // Create fulfillment orders for due meals.
  for (const id of await subscriptionsNeedingFulfillment()) {
    const fulfilled = await fulfillSubscriptionMeals(id);
    result.ordersCreated += fulfilled.created;
  }

  return result;
}

// ---------------------------------------------------------------------------
// Detail serializer (shared by customer/provider/admin-adjacent reads)
// ---------------------------------------------------------------------------

const subscriptionDetailSelect = {
  id: true,
  status: true,
  fulfillment: true,
  startDate: true,
  endDate: true,
  addressId: true,
  addressSnapshot: true,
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
  providerBusiness: {
    select: { id: true, slug: true, businessName: true, city: true },
  },
  plan: { select: { id: true, name: true, slug: true } },
  address: {
    select: { id: true, label: true, line1: true, line2: true, city: true, state: true, pincode: true },
  },
  meals: {
    orderBy: [{ serviceDate: "asc" }, { mealType: "asc" }],
    take: 300,
    select: mealSelect,
  },
  skips: {
    orderBy: { serviceDate: "asc" },
    take: 100,
    select: {
      id: true,
      serviceDate: true,
      mealType: true,
      reason: true,
      status: true,
      createdAt: true,
    },
  },
  pauses: {
    orderBy: { startDate: "asc" },
    select: {
      id: true,
      startDate: true,
      endDate: true,
      reason: true,
      status: true,
      createdAt: true,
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
  payments: {
    select: {
      id: true,
      paymentNumber: true,
      amount: true,
      status: true,
      method: true,
      paidAt: true,
      createdAt: true,
    },
  },
} satisfies Prisma.SubscriptionSelect;

export async function getSubscriptionDetail(subscriptionId: string) {
  const subscription = await prisma.subscription.findUnique({
    where: { id: subscriptionId },
    select: subscriptionDetailSelect,
  });
  if (!subscription) throw notFound("Subscription not found");
  return subscription;
}

export { TERMINAL_SUBSCRIPTION_STATUSES, ACTIVE_SUBSCRIPTION_STATUSES };
