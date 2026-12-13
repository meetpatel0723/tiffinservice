import "dotenv/config";
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import {
  UserRoleType,
  ProviderStatus,
  DeliveryMode,
  FulfillmentMode,
  SubscriptionStatus,
  SubscriptionScheduleStatus,
  OrderStatus,
  PaymentStatus,
  DayOfWeek,
  MealType,
} from "../generated/prisma/client";
import { hashPassword } from "../lib/auth/password";
import { AuthError } from "../lib/auth/errors";
import { purchaseSubscription } from "../lib/subscriptions/service";
import {
  activateSubscription,
  cancelSubscription,
  fulfillSubscriptionMeals,
  getSubscriptionDetail,
  pauseSubscription,
  processSubscriptionLifecycle,
  resumeSubscription,
  skipSubscriptionMeal,
  syncSubscriptionMealsForOrder,
} from "../lib/subscriptions/service";
import {
  listCustomerSubscriptions,
  getCustomerSubscription,
} from "../lib/customer/subscriptions";
import {
  getProviderSubscription,
  getProviderSubscriptionMeals,
  listProviderSubscriptions,
} from "../lib/provider/subscriptions";
import { listPublicSubscriptionPlans } from "../lib/subscriptions/plans";
import { getSubscription, updateSubscription } from "../lib/admin/subscriptions";
import { updateProviderOrderStatus } from "../lib/provider/orders";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const run = Date.now();

const customerIds: string[] = [];
const providerUserIds: string[] = [];
const adminUserIds: string[] = [];
const businessIds: string[] = [];
const planIds: string[] = [];
const subscriptionIds: string[] = [];
const orderIds: string[] = [];

let seq = 0;
function nextPhone() {
  seq += 1;
  // 10-digit Indian mobile, unique across runs (run suffix + sequence).
  return `7${String(run).slice(-6)}${String(seq).padStart(3, "0")}`;
}

function dateOnly(daysAhead: number) {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString().slice(0, 10);
}

function nextWeekday(target: DayOfWeek) {
  // Returns a YYYY-MM-DD string for the next occurrence of `target` (UTC).
  const map: DayOfWeek[] = [
    DayOfWeek.SUNDAY,
    DayOfWeek.MONDAY,
    DayOfWeek.TUESDAY,
    DayOfWeek.WEDNESDAY,
    DayOfWeek.THURSDAY,
    DayOfWeek.FRIDAY,
    DayOfWeek.SATURDAY,
  ];
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  let delta = (map.indexOf(target) - today.getUTCDay() + 7) % 7;
  if (delta === 0) delta = 7;
  return dateOnly(delta);
}

const ALL_DAYS: DayOfWeek[] = [
  DayOfWeek.MONDAY,
  DayOfWeek.TUESDAY,
  DayOfWeek.WEDNESDAY,
  DayOfWeek.THURSDAY,
  DayOfWeek.FRIDAY,
  DayOfWeek.SATURDAY,
  DayOfWeek.SUNDAY,
];

async function createCustomer(suffix: string) {
  const user = await prisma.user.create({
    data: {
      name: `Sub Customer ${suffix}`,
      email: `sub-cust-${suffix}-${run}@example.com`,
      phone: nextPhone(),
      passwordHash: await hashPassword("CustomerPass1"),
      roles: { create: { role: UserRoleType.CUSTOMER } },
      customerProfile: { create: { displayName: `Sub Customer ${suffix}` } },
    },
    select: { id: true },
  });
  customerIds.push(user.id);
  return user.id;
}

async function createProvider(suffix: string, overrides: Record<string, unknown> = {}) {
  const user = await prisma.user.create({
    data: {
      name: `Sub Provider ${suffix}`,
      email: `sub-prov-${suffix}-${run}@example.com`,
      phone: nextPhone(),
      passwordHash: await hashPassword("ProviderPass1"),
      roles: { create: { role: UserRoleType.PROVIDER } },
      providerProfile: { create: { displayName: `Sub Provider ${suffix}` } },
    },
    select: { id: true, providerProfile: { select: { id: true } } },
  });
  providerUserIds.push(user.id);

  const business = await prisma.providerBusiness.create({
    data: {
      providerProfileId: user.providerProfile!.id,
      slug: `sub-${suffix}-${run}-${seq}`,
      businessName: `Sub Provider ${suffix}`,
      businessType: "HOME_KITCHEN",
      status: ProviderStatus.APPROVED,
      isPublished: true,
      publishedAt: new Date(),
      city: "Ahmedabad",
      state: "Gujarat",
      pincode: "380015",
      country: "India",
      deliveryMode: DeliveryMode.BOTH,
      baseDeliveryFee: 0,
      minOrderAmount: 0,
      prepTimeMinutes: 10,
      avgDeliveryTimeMinutes: 20,
      ...overrides,
    },
    select: { id: true },
  });
  businessIds.push(business.id);
  return { userId: user.id, profileId: user.providerProfile!.id, businessId: business.id };
}

async function createAdmin() {
  const role = await prisma.adminRole.create({
    data: { name: `SUB_ROLE_${run}`, description: "subscriptions test role" },
    select: { id: true },
  });
  const user = await prisma.user.create({
    data: {
      name: `Sub Admin ${run}`,
      email: `sub-admin-${run}@example.com`,
      phone: nextPhone(),
      passwordHash: await hashPassword("AdminPass1"),
      roles: { create: { role: UserRoleType.ADMIN } },
      adminProfile: { create: { adminRoleId: role.id } },
    },
    select: { id: true },
  });
  adminUserIds.push(user.id);
  return user.id;
}

async function createPlan(
  providerBusinessId: string,
  overrides: Record<string, unknown> = {}
) {
  seq += 1;
  const plan = await prisma.subscriptionPlan.create({
    data: {
      providerBusinessId,
      name: `Sub Plan ${seq}`,
      slug: `sub-plan-${seq}-${run}`,
      description: "Test subscription plan",
      durationType: "CUSTOM",
      durationDays: 14,
      mealsPerDay: 1,
      totalMeals: 14,
      mealTypes: [MealType.LUNCH],
      serviceDays: ALL_DAYS,
      fulfillmentModes: [FulfillmentMode.DELIVERY, FulfillmentMode.PICKUP],
      price: 1400,
      currency: "INR",
      includedServices: ["Lunch delivery"],
      skipMealPolicy: "Skip up to 2 meals per week",
      pausePolicy: "Pause up to 5 days",
      maxSkipsPerWeek: 2,
      maxPauseDays: 5,
      isPublished: true,
      isActive: true,
      publishedAt: new Date(),
      ...overrides,
    },
    select: { id: true, slug: true, name: true, price: true },
  });
  planIds.push(plan.id);
  return plan;
}

async function createAddress(userId: string, pincode = "380015") {
  return prisma.address.create({
    data: {
      userId,
      label: "Home",
      line1: "42 Subscription Lane",
      city: "Ahmedabad",
      state: "Gujarat",
      pincode,
      phone: "9876500000",
    },
    select: { id: true },
  });
}

async function buySubscription(
  userId: string,
  planId: string,
  overrides: Record<string, unknown> = {}
) {
  const result = await purchaseSubscription(userId, {
    planId,
    startDate: dateOnly(0),
    fulfillment: FulfillmentMode.PICKUP,
    ...overrides,
  });
  subscriptionIds.push(result.subscription.id);
  return result;
}

describe("subscriptions backend", () => {
  let customerA: string;
  let customerB: string;
  let provider: { userId: string; profileId: string; businessId: string };
  let otherProvider: { userId: string; profileId: string; businessId: string };
  let planId: string;
  let planSlug: string;
  let planName: string;
  let addressId: string;

  before(async () => {
    assert.ok(process.env.DATABASE_URL, "DATABASE_URL is required for subscription tests");
    customerA = await createCustomer("a");
    customerB = await createCustomer("b");
    provider = await createProvider("main");
    otherProvider = await createProvider("other");
    await createAdmin();

    const plan = await createPlan(provider.businessId);
    planId = plan.id;
    planSlug = plan.slug;
    planName = plan.name;

    const address = await createAddress(customerA);
    addressId = address.id;
  });

  after(async () => {
    // Delete by ownership as well as tracked ids so partially-failed tests
    // cannot leave orphaned rows behind.
    const testCustomerScope = { customerId: { in: customerIds } };
    await prisma.orderStatusHistory.deleteMany({
      where: { order: { OR: [testCustomerScope, { providerBusinessId: { in: businessIds } }] } },
    });
    await prisma.orderItem.deleteMany({
      where: { order: { OR: [testCustomerScope, { providerBusinessId: { in: businessIds } }] } },
    });
    await prisma.order.deleteMany({
      where: { OR: [testCustomerScope, { providerBusinessId: { in: businessIds } }] },
    });
    await prisma.payment.deleteMany({
      where: { OR: [testCustomerScope, { providerBusinessId: { in: businessIds } }] },
    });
    await prisma.subscriptionSkip.deleteMany({
      where: { subscription: testCustomerScope },
    });
    await prisma.subscriptionPause.deleteMany({
      where: { subscription: testCustomerScope },
    });
    await prisma.subscriptionMeal.deleteMany({
      where: { subscription: testCustomerScope },
    });
    await prisma.subscription.deleteMany({ where: testCustomerScope });
    await prisma.subscriptionPlan.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.providerUnavailableDate.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.businessHours.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.providerServiceArea.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.providerBusiness.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.address.deleteMany({ where: { userId: { in: customerIds } } });
    await prisma.session.deleteMany({ where: { userId: { in: [...customerIds, ...providerUserIds, ...adminUserIds] } } });
    await prisma.user.deleteMany({ where: { id: { in: [...customerIds, ...providerUserIds, ...adminUserIds] } } });
    await prisma.adminActivityLog.deleteMany({ where: { adminUserId: { in: adminUserIds } } });
    await prisma.adminRole.deleteMany({ where: { name: `SUB_ROLE_${run}` } });
    await prisma.$disconnect();
  });

  it("creates a PENDING subscription with full plan and address snapshots", async () => {
    const result = await buySubscription(customerA, planSlug, {
      fulfillment: FulfillmentMode.DELIVERY,
      addressId,
      idempotencyKey: `sub-buy-${run}-1`,
    });
    const sub = result.subscription;
    assert.equal(result.duplicate, false);
    assert.equal(sub.status, SubscriptionStatus.PENDING);
    assert.equal(sub.planName, planName);
    assert.equal(Number(sub.planPrice), 1400);
    assert.equal(Number(sub.totalAmount), 1400);
    assert.equal(Number(sub.pricePerMeal), 100);
    assert.deepEqual(sub.planMealTypes, [MealType.LUNCH]);
    assert.equal(sub.planDurationDays, 14);
    assert.equal(sub.planMaxSkipsPerWeek, 2);
    assert.ok(sub.addressSnapshot, "address snapshot should be stored");
    assert.equal((sub.addressSnapshot as { pincode?: string }).pincode, "380015");

    // A pending (unpaid) payment placeholder exists; nothing is marked paid.
    const payment = await prisma.payment.findFirst({
      where: { subscriptionId: sub.id },
      select: { status: true, amount: true },
    });
    assert.equal(payment?.status, PaymentStatus.PENDING);
    assert.equal(Number(payment?.amount), 1400);

    // No meals are generated before activation.
    const mealCount = await prisma.subscriptionMeal.count({ where: { subscriptionId: sub.id } });
    assert.equal(mealCount, 0);

    // Idempotent replay returns the same subscription.
    const replay = await buySubscription(customerA, planSlug, {
      fulfillment: FulfillmentMode.DELIVERY,
      addressId,
      idempotencyKey: `sub-buy-${run}-1`,
    });
    assert.equal(replay.duplicate, true);
    assert.equal(replay.subscription.id, sub.id);
  });

  it("validates purchase input and plan availability", async () => {
    // Past start date rejected.
    await assert.rejects(
      () =>
        purchaseSubscription(customerA, {
          planId,
          startDate: dateOnly(-1),
          fulfillment: FulfillmentMode.PICKUP,
        }),
      /past/i
    );

    // Unpublished plan rejected.
    const draftPlan = await createPlan(provider.businessId, {
      isPublished: false,
      publishedAt: null,
    });
    await assert.rejects(
      () =>
        purchaseSubscription(customerA, {
          planId: draftPlan.id,
          startDate: dateOnly(1),
          fulfillment: FulfillmentMode.PICKUP,
        }),
      AuthError
    );

    // Plan that does not support the requested fulfillment mode.
    const pickupOnly = await createPlan(provider.businessId, {
      fulfillmentModes: [FulfillmentMode.PICKUP],
    });
    await assert.rejects(
      () =>
        purchaseSubscription(customerA, {
          planId: pickupOnly.id,
          startDate: dateOnly(1),
          fulfillment: FulfillmentMode.DELIVERY,
          addressId,
        }),
      /does not support/i
    );

    // Delivery requires an owned address.
    await assert.rejects(
      () =>
        purchaseSubscription(customerA, {
          planId,
          startDate: dateOnly(1),
          fulfillment: FulfillmentMode.DELIVERY,
        }),
      /addressId is required/i
    );
    await assert.rejects(
      () =>
        purchaseSubscription(customerA, {
          planId,
          startDate: dateOnly(1),
          fulfillment: FulfillmentMode.DELIVERY,
          addressId: "nonexistent-address",
        }),
      AuthError
    );

    // Client-supplied prices are ignored; the plan snapshot wins.
    const result = await buySubscription(customerA, planId, {
      startDate: dateOnly(2),
      fulfillment: FulfillmentMode.PICKUP,
      price: 1,
      totalAmount: 1,
    });
    assert.equal(Number(result.subscription.planPrice), 1400);
    assert.equal(Number(result.subscription.totalAmount), 1400);
  });

  it("scopes customer subscription reads to the owner", async () => {
    const { subscription } = await buySubscription(customerB, planId, {
      startDate: dateOnly(3),
      fulfillment: FulfillmentMode.PICKUP,
    });

    const own = await getCustomerSubscription(customerB, subscription.id);
    assert.equal(own.id, subscription.id);

    await assert.rejects(() => getCustomerSubscription(customerA, subscription.id), AuthError);
    const list = await listCustomerSubscriptions(customerA, new URLSearchParams());
    assert.ok(!list.data.some((item) => item.id === subscription.id));
  });

  it("activates a subscription and generates the full meal schedule", async () => {
    const { subscription } = await buySubscription(customerA, planId, {
      startDate: dateOnly(0),
      fulfillment: FulfillmentMode.PICKUP,
      idempotencyKey: `sub-act-${run}`,
    });

    const activated = await activateSubscription(subscription.id);
    assert.equal(activated.status, SubscriptionStatus.ACTIVE);
    assert.equal(activated.activated, true);

    // 14-day plan, every day a service day, 1 meal/day => 14 meals.
    const meals = await prisma.subscriptionMeal.findMany({
      where: { subscriptionId: subscription.id },
      orderBy: { serviceDate: "asc" },
    });
    assert.equal(meals.length, 14);
    assert.ok(meals.every((meal) => meal.mealType === MealType.LUNCH));
    assert.ok(meals.every((meal) => meal.scheduleStatus === SubscriptionScheduleStatus.SCHEDULED));

    const detail = await getSubscriptionDetail(subscription.id);
    assert.equal(detail.endDate !== null, true);
    assert.equal(detail.status, SubscriptionStatus.ACTIVE);

    // Re-activation is idempotent and does not duplicate meals.
    await activateSubscription(subscription.id);
    const recount = await prisma.subscriptionMeal.count({
      where: { subscriptionId: subscription.id },
    });
    assert.equal(recount, 14);
  });

  it("respects service days and meal types when scheduling", async () => {
    const mondayPlan = await createPlan(provider.businessId, {
      serviceDays: [DayOfWeek.MONDAY],
      durationDays: 28,
      totalMeals: 4,
      mealsPerDay: 2,
      mealTypes: [MealType.LUNCH, MealType.DINNER],
    });
    const start = nextWeekday(DayOfWeek.MONDAY);
    const { subscription } = await buySubscription(customerA, mondayPlan.id, {
      startDate: start,
      fulfillment: FulfillmentMode.PICKUP,
      idempotencyKey: `sub-days-${run}`,
    });
    await activateSubscription(subscription.id);

    const meals = await prisma.subscriptionMeal.findMany({
      where: { subscriptionId: subscription.id },
      orderBy: { serviceDate: "asc" },
    });
    // 28 days starting Monday => exactly 4 Mondays, 2 meals each.
    assert.equal(meals.length, 8);
    const dates = new Set(meals.map((meal) => meal.serviceDate.toISOString().slice(0, 10)));
    assert.equal(dates.size, 4);
    for (const dateStr of dates) {
      assert.equal(new Date(`${dateStr}T00:00:00.000Z`).getUTCDay(), 1);
    }
    assert.deepEqual(
      new Set(meals.map((meal) => meal.mealType)),
      new Set([MealType.LUNCH, MealType.DINNER])
    );
  });

  it("skips provider unavailable dates during scheduling", async () => {
    const unavailablePlan = await createPlan(provider.businessId, {
      durationDays: 7,
      totalMeals: 7,
    });
    const start = dateOnly(0);
    const blockedDate = new Date(`${start}T00:00:00.000Z`);
    blockedDate.setUTCDate(blockedDate.getUTCDate() + 2);
    const blocked = await prisma.providerUnavailableDate.create({
      data: {
        providerBusinessId: provider.businessId,
        date: blockedDate,
        mealType: null,
        reason: "Closed",
      },
      select: { id: true },
    });
    // Block a single meal type on another day.
    const mealBlocked = new Date(`${start}T00:00:00.000Z`);
    mealBlocked.setUTCDate(mealBlocked.getUTCDate() + 3);
    const mealBlockedRow = await prisma.providerUnavailableDate.create({
      data: {
        providerBusinessId: provider.businessId,
        date: mealBlocked,
        mealType: MealType.LUNCH,
      },
      select: { id: true },
    });

    const { subscription } = await buySubscription(customerA, unavailablePlan.id, {
      startDate: start,
      fulfillment: FulfillmentMode.PICKUP,
      idempotencyKey: `sub-unavail-${run}`,
    });
    await activateSubscription(subscription.id);

    const meals = await prisma.subscriptionMeal.findMany({
      where: { subscriptionId: subscription.id },
    });
    const dates = meals.map((meal) => meal.serviceDate.toISOString().slice(0, 10));
    assert.ok(!dates.includes(blockedDate.toISOString().slice(0, 10)));
    // The meal-type-specific block removes that day's only meal too (LUNCH plan).
    assert.ok(!dates.includes(mealBlocked.toISOString().slice(0, 10)));
    assert.equal(meals.length, 5);

    // Remove fixtures so later tests on this business are unaffected.
    await prisma.providerUnavailableDate.deleteMany({
      where: { id: { in: [blocked.id, mealBlockedRow.id] } },
    });
  });

  it("creates zero-total fulfillment orders exactly once", async () => {
    const { subscription } = await buySubscription(customerA, planId, {
      startDate: dateOnly(0),
      fulfillment: FulfillmentMode.PICKUP,
      idempotencyKey: `sub-fulfill-${run}`,
    });
    await activateSubscription(subscription.id);

    // Only today's meal is due (serviceDate <= today).
    const due = await prisma.subscriptionMeal.findMany({
      where: { subscriptionId: subscription.id, serviceDate: new Date(`${dateOnly(0)}T00:00:00.000Z`) },
    });
    assert.ok(due.length >= 1);

    const paymentCountBefore = await prisma.payment.count({
      where: { subscriptionId: subscription.id },
    });

    const first = await fulfillSubscriptionMeals(subscription.id);
    assert.equal(first.created, due.length);

    const orders = await prisma.order.findMany({
      where: { subscriptionId: subscription.id },
      include: { items: true },
    });
    assert.equal(orders.length, due.length);
    orderIds.push(...orders.map((order) => order.id));
    for (const order of orders) {
      assert.equal(order.customerId, customerA);
      assert.equal(order.providerBusinessId, provider.businessId);
      assert.equal(Number(order.total), 0);
      assert.equal(Number(order.subtotal), 0);
      assert.equal(Number(order.deliveryFee), 0);
      assert.equal(order.status, OrderStatus.PLACED);
      assert.equal(order.items.length, 1);
      assert.equal(order.items[0].subscriptionMealId !== null, true);
    }

    // Re-running fulfillment creates no duplicates.
    const second = await fulfillSubscriptionMeals(subscription.id);
    assert.equal(second.created, 0);
    const recount = await prisma.order.count({ where: { subscriptionId: subscription.id } });
    assert.equal(recount, due.length);

    // No additional charges: still exactly one pending subscription payment.
    const paymentCountAfter = await prisma.payment.count({
      where: { subscriptionId: subscription.id },
    });
    assert.equal(paymentCountAfter, paymentCountBefore);

    // Concurrent fulfillment runs are safe.
    const { subscription: sub2 } = await buySubscription(customerA, planId, {
      startDate: dateOnly(0),
      fulfillment: FulfillmentMode.PICKUP,
      idempotencyKey: `sub-fulfill-race-${run}`,
    });
    await activateSubscription(sub2.id);
    await Promise.all([
      fulfillSubscriptionMeals(sub2.id),
      fulfillSubscriptionMeals(sub2.id),
      fulfillSubscriptionMeals(sub2.id),
    ]);
    const raceOrders = await prisma.order.findMany({
      where: { subscriptionId: sub2.id },
      select: { id: true },
    });
    orderIds.push(...raceOrders.map((order) => order.id));
    const due2 = await prisma.subscriptionMeal.count({
      where: { subscriptionId: sub2.id, serviceDate: new Date(`${dateOnly(0)}T00:00:00.000Z`) },
    });
    assert.equal(raceOrders.length, due2);
  });

  it("syncs subscription meal fulfillment status from order lifecycle", async () => {
    const { subscription } = await buySubscription(customerA, planId, {
      startDate: dateOnly(0),
      fulfillment: FulfillmentMode.PICKUP,
      idempotencyKey: `sub-sync-${run}`,
    });
    await activateSubscription(subscription.id);
    await fulfillSubscriptionMeals(subscription.id);

    const order = await prisma.order.findFirstOrThrow({
      where: { subscriptionId: subscription.id },
      include: { items: { where: { subscriptionMealId: { not: null } } } },
    });
    orderIds.push(order.id);
    const mealId = order.items[0].subscriptionMealId!;

    await updateProviderOrderStatus(provider.profileId, provider.userId, order.id, {
      status: "CONFIRMED",
    });
    let meal = await prisma.subscriptionMeal.findUniqueOrThrow({ where: { id: mealId } });
    assert.equal(meal.fulfillmentStatus, "CONFIRMED");

    // Walk the lifecycle to DELIVERED and confirm completedMeals increments once.
    for (const status of ["PREPARING", "READY", "DELIVERED"]) {
      await updateProviderOrderStatus(provider.profileId, provider.userId, order.id, { status });
    }
    meal = await prisma.subscriptionMeal.findUniqueOrThrow({ where: { id: mealId } });
    assert.equal(meal.fulfillmentStatus, "DELIVERED");
    const sub = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
      select: { completedMeals: true },
    });
    assert.equal(sub.completedMeals, 1);

    await syncSubscriptionMealsForOrder(order.id);
    const subAfter = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
      select: { completedMeals: true },
    });
    assert.equal(subAfter.completedMeals, 1);
  });

  it("lets customers skip eligible future meals only", async () => {
    const { subscription } = await buySubscription(customerA, planId, {
      startDate: dateOnly(0),
      fulfillment: FulfillmentMode.PICKUP,
      idempotencyKey: `sub-skip-${run}`,
    });
    await activateSubscription(subscription.id);

    const tomorrow = dateOnly(1);
    const skip = await skipSubscriptionMeal(customerA, subscription.id, {
      serviceDate: tomorrow,
      mealType: "LUNCH",
      reason: "Traveling",
    });
    assert.equal(skip.ok, true);

    const meal = await prisma.subscriptionMeal.findFirstOrThrow({
      where: { subscriptionId: subscription.id, serviceDate: new Date(`${tomorrow}T00:00:00.000Z`) },
    });
    assert.equal(meal.scheduleStatus, SubscriptionScheduleStatus.SKIPPED);
    assert.equal(meal.skipReason, "Traveling");

    const skipRecord = await prisma.subscriptionSkip.findFirst({
      where: { subscriptionId: subscription.id, serviceDate: new Date(`${tomorrow}T00:00:00.000Z`) },
    });
    assert.ok(skipRecord);
    const sub = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
      select: { skippedMeals: true },
    });
    assert.equal(sub.skippedMeals, 1);

    // Duplicate skip rejected.
    await assert.rejects(
      () =>
        skipSubscriptionMeal(customerA, subscription.id, {
          serviceDate: tomorrow,
          mealType: "LUNCH",
        }),
      AuthError
    );

    // Same-day meals cannot be skipped (cutoff).
    await assert.rejects(
      () =>
        skipSubscriptionMeal(customerA, subscription.id, {
          serviceDate: dateOnly(0),
          mealType: "LUNCH",
        }),
      /future meals/i
    );

    // Ownership enforced.
    await assert.rejects(
      () =>
        skipSubscriptionMeal(customerB, subscription.id, {
          serviceDate: dateOnly(2),
          mealType: "LUNCH",
        }),
      AuthError
    );

    // Skipped meals never generate fulfillment orders.
    await fulfillSubscriptionMeals(subscription.id);
    const skippedOrder = await prisma.orderItem.findFirst({
      where: { subscriptionMealId: meal.id },
    });
    assert.equal(skippedOrder, null);
  });

  it("enforces the plan skip limit per week", async () => {
    const limitedPlan = await createPlan(provider.businessId, {
      maxSkipsPerWeek: 1,
      durationDays: 14,
      totalMeals: 14,
    });
    const { subscription } = await buySubscription(customerA, limitedPlan.id, {
      startDate: dateOnly(0),
      fulfillment: FulfillmentMode.PICKUP,
      idempotencyKey: `sub-skiplimit-${run}`,
    });
    await activateSubscription(subscription.id);

    await skipSubscriptionMeal(customerA, subscription.id, {
      serviceDate: dateOnly(1),
      mealType: "LUNCH",
    });
    await assert.rejects(
      () =>
        skipSubscriptionMeal(customerA, subscription.id, {
          serviceDate: dateOnly(2),
          mealType: "LUNCH",
        }),
      /at most 1 skips per week/i
    );
  });

  it("pauses, resumes, and extends the subscription schedule", async () => {
    const { subscription } = await buySubscription(customerA, planId, {
      startDate: dateOnly(0),
      fulfillment: FulfillmentMode.PICKUP,
      idempotencyKey: `sub-pause-${run}`,
    });
    await activateSubscription(subscription.id);

    const before = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
      select: { endDate: true, pausedDays: true },
    });

    // Pause a 3-day window starting tomorrow.
    const pauseStart = new Date(`${dateOnly(1)}T00:00:00.000Z`);
    const pauseEnd = new Date(pauseStart);
    pauseEnd.setUTCDate(pauseEnd.getUTCDate() + 2);
    const paused = await pauseSubscription(customerA, subscription.id, {
      startDate: dateOnly(1),
      endDate: pauseEnd.toISOString().slice(0, 10),
      reason: "Vacation",
    });
    assert.equal(paused.subscription.pausedDays, 3);

    const during = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
      select: { endDate: true, status: true },
    });
    // End date extended by the pause length; still ACTIVE (pause starts tomorrow).
    assert.equal(
      during.endDate!.getTime() - before.endDate!.getTime(),
      3 * 86_400_000
    );
    assert.equal(during.status, SubscriptionStatus.ACTIVE);

    const pausedMeals = await prisma.subscriptionMeal.findMany({
      where: {
        subscriptionId: subscription.id,
        serviceDate: { gte: pauseStart, lte: pauseEnd },
      },
    });
    assert.ok(pausedMeals.length > 0);
    assert.ok(
      pausedMeals.every((meal) => meal.scheduleStatus === SubscriptionScheduleStatus.PAUSED)
    );

    // Overlapping pause rejected.
    await assert.rejects(
      () =>
        pauseSubscription(customerA, subscription.id, {
          startDate: dateOnly(2),
          endDate: dateOnly(4),
        }),
      AuthError
    );

    // Resume early (before the pause window ends): unused days are returned.
    const resumed = await resumeSubscription(customerA, subscription.id);
    const after = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
      select: { endDate: true, status: true, pausedDays: true },
    });
    // Pause started tomorrow, so resuming today cancels it entirely.
    assert.equal(after.status, SubscriptionStatus.ACTIVE);
    assert.equal(after.pausedDays, 0);
    assert.equal(after.endDate!.getTime(), before.endDate!.getTime());

    const restored = await prisma.subscriptionMeal.findMany({
      where: {
        subscriptionId: subscription.id,
        serviceDate: { gte: pauseStart, lte: pauseEnd },
      },
    });
    assert.ok(
      restored.every((meal) => meal.scheduleStatus === SubscriptionScheduleStatus.SCHEDULED)
    );
    assert.ok(resumed.subscription.id === subscription.id);
  });

  it("enforces cumulative pause limits", async () => {
    const limitedPlan = await createPlan(provider.businessId, {
      maxPauseDays: 2,
      durationDays: 14,
      totalMeals: 14,
    });
    const { subscription } = await buySubscription(customerA, limitedPlan.id, {
      startDate: dateOnly(0),
      fulfillment: FulfillmentMode.PICKUP,
      idempotencyKey: `sub-pauselimit-${run}`,
    });
    await activateSubscription(subscription.id);

    await pauseSubscription(customerA, subscription.id, {
      startDate: dateOnly(1),
      endDate: dateOnly(2),
    });
    await assert.rejects(
      () =>
        pauseSubscription(customerA, subscription.id, {
          startDate: dateOnly(4),
          endDate: dateOnly(6),
        }),
      /at most 2 paused days/i
    );
  });

  it("cancels subscriptions idempotently and preserves history", async () => {
    const { subscription } = await buySubscription(customerA, planId, {
      startDate: dateOnly(0),
      fulfillment: FulfillmentMode.PICKUP,
      idempotencyKey: `sub-cancel-${run}`,
    });
    await activateSubscription(subscription.id);
    await fulfillSubscriptionMeals(subscription.id);

    const cancelled = await cancelSubscription(customerA, subscription.id, {
      reason: "No longer needed",
    });
    assert.equal(cancelled.subscription.status, SubscriptionStatus.CANCELLED);
    assert.equal(cancelled.cancelled, true);

    // Future scheduled meals cancelled; today's fulfilled order preserved.
    const futureMeals = await prisma.subscriptionMeal.count({
      where: {
        subscriptionId: subscription.id,
        serviceDate: { gt: new Date(`${dateOnly(0)}T00:00:00.000Z`) },
        scheduleStatus: { not: SubscriptionScheduleStatus.CANCELLED },
      },
    });
    assert.equal(futureMeals, 0);
    const orders = await prisma.order.count({ where: { subscriptionId: subscription.id } });
    assert.ok(orders >= 1);

    // Pending payment cancelled; no refund processed.
    const payment = await prisma.payment.findFirst({
      where: { subscriptionId: subscription.id },
    });
    assert.equal(payment?.status, PaymentStatus.CANCELLED);

    // Repeat cancellation is idempotent.
    const again = await cancelSubscription(customerA, subscription.id, {
      reason: "No longer needed",
    });
    assert.equal(again.cancelled, false);
    assert.equal(again.subscription.status, SubscriptionStatus.CANCELLED);

    // Terminal subscriptions reject pause/skip.
    await assert.rejects(
      () =>
        pauseSubscription(customerA, subscription.id, {
          startDate: dateOnly(5),
          endDate: dateOnly(6),
        }),
      AuthError
    );
    await assert.rejects(
      () =>
        skipSubscriptionMeal(customerA, subscription.id, {
          serviceDate: dateOnly(5),
          mealType: "LUNCH",
        }),
      AuthError
    );
  });

  it("expires subscriptions whose window has ended", async () => {
    const { subscription } = await buySubscription(customerA, planId, {
      startDate: dateOnly(0),
      fulfillment: FulfillmentMode.PICKUP,
      idempotencyKey: `sub-expire-${run}`,
    });
    await activateSubscription(subscription.id);

    // Force the window into the past.
    const pastEnd = new Date(`${dateOnly(-1)}T00:00:00.000Z`);
    await prisma.subscription.update({
      where: { id: subscription.id },
      data: { endDate: pastEnd },
    });

    const result = await processSubscriptionLifecycle();
    assert.ok(result.expired >= 1);

    const sub = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
      select: { status: true },
    });
    assert.equal(sub.status, SubscriptionStatus.EXPIRED);

    // Re-running the sweep is a no-op for this subscription.
    await processSubscriptionLifecycle();
    const again = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
      select: { status: true },
    });
    assert.equal(again.status, SubscriptionStatus.EXPIRED);
  });

  it("scopes provider subscription APIs to the owning business", async () => {
    const { subscription } = await buySubscription(customerA, planId, {
      startDate: dateOnly(0),
      fulfillment: FulfillmentMode.PICKUP,
      idempotencyKey: `sub-provider-${run}`,
    });

    const list = await listProviderSubscriptions(provider.profileId, new URLSearchParams());
    assert.ok(list.data.some((item) => item.id === subscription.id));
    const filtered = await listProviderSubscriptions(
      provider.profileId,
      new URLSearchParams({ status: "PENDING", planId })
    );
    assert.ok(filtered.data.every((item) => item.status === "PENDING" && item.plan?.id === planId));

    const detail = await getProviderSubscription(provider.profileId, subscription.id);
    assert.equal(detail.id, subscription.id);
    assert.equal(detail.customer.id, customerA);
    // Provider view must not leak the customer email.
    assert.equal("email" in detail.customer, false);

    const meals = await getProviderSubscriptionMeals(
      provider.profileId,
      subscription.id,
      new URLSearchParams()
    );
    assert.ok(Array.isArray(meals.data));

    // Other provider cannot see it.
    await assert.rejects(() => getProviderSubscription(otherProvider.profileId, subscription.id), AuthError);
    const otherList = await listProviderSubscriptions(otherProvider.profileId, new URLSearchParams());
    assert.ok(!otherList.data.some((item) => item.id === subscription.id));
  });

  it("exposes published plans through public discovery only", async () => {
    const publicPlans = await listPublicSubscriptionPlans(provider.businessId);
    assert.ok(publicPlans.data.some((plan) => plan.id === planId));

    const draftPlan = await createPlan(provider.businessId, {
      isPublished: false,
      publishedAt: null,
    });
    const after = await listPublicSubscriptionPlans(provider.businessId);
    assert.ok(!after.data.some((plan) => plan.id === draftPlan.id));

    await assert.rejects(() => listPublicSubscriptionPlans("missing-provider"), AuthError);
  });

  it("supports admin subscription management and activation", async () => {
    const { subscription } = await buySubscription(customerA, planId, {
      startDate: dateOnly(0),
      fulfillment: FulfillmentMode.PICKUP,
      idempotencyKey: `sub-admin-${run}`,
    });

    // Admin detail includes scheduled meals and fulfillment links.
    const detail = await getSubscription(subscription.id);
    assert.equal(detail.id, subscription.id);
    assert.ok(Array.isArray(detail.meals));

    // Admin activation runs the same boundary as internal activation.
    const activated = await updateSubscription(subscription.id, { status: "ACTIVE" });
    assert.equal(activated.status, SubscriptionStatus.ACTIVE);
    const meals = await prisma.subscriptionMeal.count({
      where: { subscriptionId: subscription.id },
    });
    assert.equal(meals, 14);

    // Admin cannot mutate financial snapshots through the update endpoint.
    await updateSubscription(subscription.id, {
      status: "CANCELLED",
      cancellationReason: "Admin cleanup",
      adminNotes: "Test note",
      planPrice: 1,
      totalAmount: 1,
    });
    const after = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
      select: { status: true, planPrice: true, totalAmount: true, adminNotes: true },
    });
    assert.equal(after.status, SubscriptionStatus.CANCELLED);
    assert.equal(Number(after.planPrice), 1400);
    assert.equal(Number(after.totalAmount), 1400);
    assert.equal(after.adminNotes, "Test note");

    // Future meals were cancelled by the admin action.
    const openMeals = await prisma.subscriptionMeal.count({
      where: {
        subscriptionId: subscription.id,
        scheduleStatus: { in: [SubscriptionScheduleStatus.SCHEDULED, SubscriptionScheduleStatus.PAUSED] },
        serviceDate: { gte: new Date(`${dateOnly(0)}T00:00:00.000Z`) },
      },
    });
    assert.equal(openMeals, 0);
  });

  it("does not generate fulfillment orders for paused dates", async () => {
    const { subscription } = await buySubscription(customerA, planId, {
      startDate: dateOnly(0),
      fulfillment: FulfillmentMode.PICKUP,
      idempotencyKey: `sub-pausefulfill-${run}`,
    });
    await activateSubscription(subscription.id);

    // Pause starting today for 2 days.
    await pauseSubscription(customerA, subscription.id, {
      startDate: dateOnly(0),
      endDate: dateOnly(1),
    });
    const sub = await prisma.subscription.findUniqueOrThrow({
      where: { id: subscription.id },
      select: { status: true },
    });
    assert.equal(sub.status, SubscriptionStatus.PAUSED);

    await fulfillSubscriptionMeals(subscription.id);
    const orders = await prisma.order.findMany({
      where: { subscriptionId: subscription.id },
      select: { id: true },
    });
    orderIds.push(...orders.map((order) => order.id));
    // Today and tomorrow are paused => no orders for those dates.
    const pausedOrders = await prisma.order.count({
      where: {
        subscriptionId: subscription.id,
        serviceDate: { in: [new Date(`${dateOnly(0)}T00:00:00.000Z`), new Date(`${dateOnly(1)}T00:00:00.000Z`)] },
      },
    });
    assert.equal(pausedOrders, 0);
    // Subscription is PAUSED so fulfillment is skipped entirely anyway.
    assert.equal(orders.length, 0);
  });
});
