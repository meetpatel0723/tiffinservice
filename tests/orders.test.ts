import "dotenv/config";
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import {
  UserRoleType,
  ProviderStatus,
  FoodType,
  MealType,
  DeliveryMode,
  FulfillmentMode,
  OrderStatus,
  CouponStatus,
  CouponDiscountType,
} from "../generated/prisma/client";
import { hashPassword } from "../lib/auth/password";
import { AuthError } from "../lib/auth/errors";
import {
  addCartItem,
  getCart,
  updateCartItem,
  removeCartItem,
  clearCart,
} from "../lib/customer/cart";
import { quoteCheckout } from "../lib/customer/checkout";
import {
  placeOrder,
  listCustomerOrders,
  getCustomerOrder,
  cancelCustomerOrder,
} from "../lib/customer/orders";
import {
  listProviderOrders,
  getProviderOrder,
  updateProviderOrderStatus,
} from "../lib/provider/orders";
import { updateOrderStatus, getOrder, listOrders } from "../lib/admin/orders";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const run = Date.now();

const customerIds: string[] = [];
const providerUserIds: string[] = [];
const adminUserIds: string[] = [];
const businessIds: string[] = [];
const categoryIds: string[] = [];
const foodItemIds: string[] = [];
const couponIds: string[] = [];
const orderIds: string[] = [];

let seq = 0;
function nextPhone() {
  seq += 1;
  return `8${String(seq).padStart(9, "0")}`;
}

function futureDate(daysAhead = 1) {
  return new Date(Date.now() + daysAhead * 86_400_000).toISOString().slice(0, 10);
}

async function createCustomer(suffix: string) {
  const user = await prisma.user.create({
    data: {
      name: `Orders Customer ${suffix}`,
      email: `orders-cust-${suffix}-${run}@example.com`,
      phone: nextPhone(),
      passwordHash: await hashPassword("CustomerPass1"),
      roles: { create: { role: UserRoleType.CUSTOMER } },
      customerProfile: { create: { displayName: `Orders Customer ${suffix}` } },
    },
    select: { id: true },
  });
  customerIds.push(user.id);
  return user.id;
}

async function createProvider(suffix: string, overrides: Record<string, unknown> = {}) {
  const user = await prisma.user.create({
    data: {
      name: `Orders Provider ${suffix}`,
      email: `orders-prov-${suffix}-${run}@example.com`,
      phone: nextPhone(),
      passwordHash: await hashPassword("ProviderPass1"),
      roles: { create: { role: UserRoleType.PROVIDER } },
      providerProfile: { create: { displayName: `Orders Provider ${suffix}` } },
    },
    select: { id: true, providerProfile: { select: { id: true } } },
  });
  providerUserIds.push(user.id);

  const business = await prisma.providerBusiness.create({
    data: {
      providerProfileId: user.providerProfile!.id,
      slug: `orders-${suffix}-${run}-${seq}`,
      businessName: `Orders Provider ${suffix}`,
      businessType: "HOME_KITCHEN",
      status: ProviderStatus.APPROVED,
      isPublished: true,
      publishedAt: new Date(),
      city: "Ahmedabad",
      state: "Gujarat",
      pincode: "380015",
      country: "India",
      deliveryMode: DeliveryMode.BOTH,
      baseDeliveryFee: 40,
      minOrderAmount: 0,
      prepTimeMinutes: 20,
      avgDeliveryTimeMinutes: 30,
      ...overrides,
    },
    select: { id: true },
  });
  businessIds.push(business.id);
  return { userId: user.id, profileId: user.providerProfile!.id, businessId: business.id };
}

async function createAdmin() {
  const role = await prisma.adminRole.create({
    data: { name: `ORD_ROLE_${run}`, description: "orders test role" },
    select: { id: true },
  });
  const user = await prisma.user.create({
    data: {
      name: `Orders Admin ${run}`,
      email: `orders-admin-${run}@example.com`,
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

async function createFoodItem(
  providerBusinessId: string,
  categoryId: string,
  slug: string,
  overrides: Record<string, unknown> = {}
) {
  const item = await prisma.foodItem.create({
    data: {
      providerBusinessId,
      categoryId,
      name: `Order Item ${slug}`,
      slug,
      price: 100,
      foodType: FoodType.VEG,
      availableMealTypes: [MealType.LUNCH, MealType.DINNER],
      isPublished: true,
      isAvailable: true,
      ...overrides,
    },
    select: { id: true },
  });
  foodItemIds.push(item.id);
  return item.id;
}

async function createAddress(userId: string, pincode = "380015") {
  return prisma.address.create({
    data: {
      userId,
      label: "Home",
      line1: "42 Orders Lane",
      city: "Ahmedabad",
      state: "Gujarat",
      pincode,
      phone: "9876500000",
    },
    select: { id: true },
  });
}

async function createCoupon(data: {
  code: string;
  discountType?: CouponDiscountType;
  discountValue?: number;
  providerBusinessId?: string | null;
  minOrderAmount?: number;
  maxDiscountAmount?: number | null;
  usageLimit?: number | null;
  usedCount?: number;
  startDate?: Date | null;
  endDate?: Date | null;
  status?: CouponStatus;
}) {
  const coupon = await prisma.coupon.create({
    data: {
      code: data.code,
      discountType: data.discountType ?? CouponDiscountType.PERCENT,
      discountValue: data.discountValue ?? 10,
      providerBusinessId: data.providerBusinessId ?? null,
      minOrderAmount: data.minOrderAmount ?? 0,
      maxDiscountAmount: data.maxDiscountAmount ?? null,
      usageLimit: data.usageLimit ?? null,
      usedCount: data.usedCount ?? 0,
      startDate: data.startDate ?? null,
      endDate: data.endDate ?? null,
      status: data.status ?? CouponStatus.ACTIVE,
    },
    select: { id: true, code: true },
  });
  couponIds.push(coupon.id);
  return coupon;
}

async function addItem(userId: string, foodItemId: string, overrides: Record<string, unknown> = {}) {
  return addCartItem(userId, {
    foodItemId,
    mealType: "LUNCH",
    serviceDate: futureDate(1),
    quantity: 1,
    ...overrides,
  });
}

describe("orders backend", () => {
  let customerA: string;
  let customerB: string;
  let provider: { userId: string; profileId: string; businessId: string };
  let otherProvider: { userId: string; profileId: string; businessId: string };
  let categoryId: string;
  let itemId: string;
  let item2Id: string;
  let unavailableItemId: string;
  let otherItemId: string;
  let addressId: string;
  let adminUserId: string;

  before(async () => {
    assert.ok(process.env.DATABASE_URL, "DATABASE_URL is required for order tests");
    customerA = await createCustomer("a");
    customerB = await createCustomer("b");
    provider = await createProvider("main");
    otherProvider = await createProvider("other");
    adminUserId = await createAdmin();

    const category = await prisma.foodCategory.create({
      data: {
        name: `Orders Category ${run}`,
        slug: `orders-category-${run}`,
        isActive: true,
      },
      select: { id: true },
    });
    categoryIds.push(category.id);
    categoryId = category.id;

    await prisma.providerFoodCategory.create({
      data: { providerBusinessId: provider.businessId, foodCategoryId: categoryId },
    });
    await prisma.providerFoodCategory.create({
      data: { providerBusinessId: otherProvider.businessId, foodCategoryId: categoryId },
    });

    itemId = await createFoodItem(provider.businessId, categoryId, `ord-item-a-${run}`, { price: 120 });
    item2Id = await createFoodItem(provider.businessId, categoryId, `ord-item-b-${run}`, { price: 80 });
    unavailableItemId = await createFoodItem(provider.businessId, categoryId, `ord-item-off-${run}`, {
      isAvailable: false,
    });
    otherItemId = await createFoodItem(otherProvider.businessId, categoryId, `ord-item-other-${run}`);

    const address = await createAddress(customerA);
    addressId = address.id;
  });

  after(async () => {
    await prisma.couponUsage.deleteMany({ where: { customerId: { in: customerIds } } });
    await prisma.orderStatusHistory.deleteMany({ where: { order: { customerId: { in: customerIds } } } });
    await prisma.orderItem.deleteMany({ where: { order: { customerId: { in: customerIds } } } });
    await prisma.payment.deleteMany({ where: { customerId: { in: customerIds } } });
    await prisma.order.deleteMany({ where: { customerId: { in: customerIds } } });
    await prisma.cartItem.deleteMany({ where: { cart: { userId: { in: customerIds } } } });
    await prisma.cart.deleteMany({ where: { userId: { in: customerIds } } });
    await prisma.coupon.deleteMany({ where: { id: { in: couponIds } } });
    await prisma.platformSetting.deleteMany({ where: { key: "orders.tax_percent" } });
    await prisma.dailyMenuItem.deleteMany({ where: { dailyMenu: { providerBusinessId: { in: businessIds } } } });
    await prisma.dailyMenu.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.weeklyMenuItem.deleteMany({ where: { weeklyMenu: { providerBusinessId: { in: businessIds } } } });
    await prisma.weeklyMenu.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.providerUnavailableDate.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.providerAvailability.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.providerServiceArea.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.foodItem.deleteMany({ where: { id: { in: foodItemIds } } });
    await prisma.providerFoodCategory.deleteMany({ where: { providerBusinessId: { in: businessIds } } });
    await prisma.foodCategory.deleteMany({ where: { id: { in: categoryIds } } });
    await prisma.providerBusiness.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.address.deleteMany({ where: { userId: { in: customerIds } } });
    await prisma.customerProfile.updateMany({ where: { userId: { in: customerIds } }, data: { defaultAddressId: null } });
    await prisma.session.deleteMany({ where: { userId: { in: [...customerIds, ...providerUserIds, ...adminUserIds] } } });
    await prisma.user.deleteMany({ where: { id: { in: [...customerIds, ...providerUserIds, ...adminUserIds] } } });
    await prisma.adminActivityLog.deleteMany({ where: { adminUserId: { in: adminUserIds } } });
    await prisma.adminRole.deleteMany({ where: { name: `ORD_ROLE_${run}` } });
    await prisma.$disconnect();
  });

  it("creates, updates, and reads a cart scoped to the customer", async () => {
    const added = await addItem(customerA, itemId, { quantity: 2 });
    assert.equal(added.cart.subtotal, 240);
    assert.equal(added.cart.itemCount, 2);

    const cart = await getCart(customerA);
    assert.equal(cart.items.length, 1);
    assert.equal(cart.items[0].unitPrice, 120);

    const updated = await updateCartItem(customerA, added.item.id, { quantity: 3 });
    assert.equal(updated.subtotal, 360);

    // Ownership: customer B cannot touch customer A's cart item.
    await assert.rejects(() => updateCartItem(customerB, added.item.id, { quantity: 1 }), AuthError);
    await assert.rejects(() => removeCartItem(customerB, added.item.id), AuthError);

    const removed = await removeCartItem(customerA, added.item.id);
    assert.equal(removed.items.length, 0);
    await clearCart(customerA);
  });

  it("rejects unavailable food items and invalid quantities", async () => {
    await assert.rejects(() => addItem(customerA, unavailableItemId), /not available/i);
    await assert.rejects(
      () => addItem(customerA, itemId, { quantity: 0 }),
      /quantity/i
    );
    await assert.rejects(
      () => addItem(customerA, itemId, { mealType: "BRUNCH" }),
      /mealType/i
    );
    await assert.rejects(
      () => addItem(customerA, itemId, { serviceDate: "2020-01-01" }),
      /past/i
    );
  });

  it("enforces single-provider carts", async () => {
    await addItem(customerA, itemId);
    await assert.rejects(() => addItem(customerA, otherItemId), /different provider/i);
    await clearCart(customerA);
  });

  it("enforces published daily menu availability", async () => {
    const serviceDate = futureDate(2);
    const menuDate = new Date(`${serviceDate}T00:00:00.000Z`);
    const menu = await prisma.dailyMenu.create({
      data: {
        providerBusinessId: provider.businessId,
        date: menuDate,
        isPublished: true,
        publishedAt: new Date(),
      },
      select: { id: true },
    });
    await prisma.dailyMenuItem.create({
      data: { dailyMenuId: menu.id, mealType: MealType.LUNCH, foodItemId: itemId },
    });

    // itemId is on the menu; item2Id is not.
    await addItem(customerA, itemId, { serviceDate });
    await assert.rejects(
      () => addItem(customerA, item2Id, { serviceDate }),
      /not on the published menu/i
    );
    await clearCart(customerA);
    await prisma.dailyMenuItem.deleteMany({ where: { dailyMenuId: menu.id } });
    await prisma.dailyMenu.delete({ where: { id: menu.id } });
  });

  it("quotes checkout with server-side pricing for pickup and delivery", async () => {
    await addItem(customerA, itemId, { quantity: 2 }); // subtotal 240

    const pickup = await quoteCheckout(customerA, {
      providerBusinessId: provider.businessId,
      fulfillment: FulfillmentMode.PICKUP,
    });
    assert.equal(pickup.subtotal, 240);
    assert.equal(pickup.deliveryFee, 0);
    assert.equal(pickup.total, 240);

    const delivery = await quoteCheckout(customerA, {
      providerBusinessId: provider.businessId,
      fulfillment: FulfillmentMode.DELIVERY,
      addressId,
    });
    assert.equal(delivery.deliveryFee, 40);
    assert.equal(delivery.total, 280);
    assert.equal(delivery.address?.pincode, "380015");

    // Delivery without an address is rejected.
    await assert.rejects(
      () =>
        quoteCheckout(customerA, {
          providerBusinessId: provider.businessId,
          fulfillment: FulfillmentMode.DELIVERY,
        }),
      /addressId/i
    );

    await clearCart(customerA);

    // Pickup is not allowed for a delivery-only provider.
    const pickupOnly = await createProvider("pickuponly", { deliveryMode: DeliveryMode.PICKUP });
    const pickupOnlyItem = await createFoodItem(
      pickupOnly.businessId,
      categoryId,
      `ord-item-pickup-${run}`
    );
    await addItem(customerA, pickupOnlyItem);
    await assert.rejects(
      () =>
        quoteCheckout(customerA, {
          providerBusinessId: pickupOnly.businessId,
          fulfillment: FulfillmentMode.DELIVERY,
          addressId,
        }),
      /does not offer delivery/i
    );
    // And pickup works for that provider.
    const pickupQuote = await quoteCheckout(customerA, {
      providerBusinessId: pickupOnly.businessId,
      fulfillment: FulfillmentMode.PICKUP,
    });
    assert.equal(pickupQuote.deliveryFee, 0);

    await clearCart(customerA);
  });

  it("validates coupons without trusting client values", async () => {
    await addItem(customerA, itemId, { quantity: 2 }); // subtotal 240

    // Client-supplied totals are ignored entirely.
    const withCoupon = await quoteCheckout(customerA, {
      providerBusinessId: provider.businessId,
      fulfillment: FulfillmentMode.PICKUP,
      couponCode: "",
      total: 1,
      discountAmount: 999,
    });
    assert.equal(withCoupon.total, 240);

    const percent = await createCoupon({ code: `PCT${run}`.slice(0, 30), discountValue: 10, maxDiscountAmount: 15 });
    const quoted = await quoteCheckout(customerA, {
      providerBusinessId: provider.businessId,
      fulfillment: FulfillmentMode.PICKUP,
      couponCode: percent.code,
    });
    assert.equal(quoted.discountAmount, 15); // 10% of 240 = 24 capped at 15
    assert.equal(quoted.total, 225);

    await assert.rejects(
      () =>
        quoteCheckout(customerA, {
          providerBusinessId: provider.businessId,
          fulfillment: FulfillmentMode.PICKUP,
          couponCode: "NOPE123",
        }),
      /invalid coupon/i
    );

    await createCoupon({
      code: `EXP${run}`.slice(0, 30),
      endDate: new Date(Date.now() - 86_400_000),
    });
    await assert.rejects(
      () =>
        quoteCheckout(customerA, {
          providerBusinessId: provider.businessId,
          fulfillment: FulfillmentMode.PICKUP,
          couponCode: `EXP${run}`.slice(0, 30),
        }),
      /expired/i
    );

    await createCoupon({
      code: `MIN${run}`.slice(0, 30),
      minOrderAmount: 500,
    });
    await assert.rejects(
      () =>
        quoteCheckout(customerA, {
          providerBusinessId: provider.businessId,
          fulfillment: FulfillmentMode.PICKUP,
          couponCode: `MIN${run}`.slice(0, 30),
        }),
      /minimum/i
    );

    const limited = await createCoupon({
      code: `LIM${run}`.slice(0, 30),
      usageLimit: 1,
      usedCount: 1,
    });
    await assert.rejects(
      () =>
        quoteCheckout(customerA, {
          providerBusinessId: provider.businessId,
          fulfillment: FulfillmentMode.PICKUP,
          couponCode: limited.code,
        }),
      /limit/i
    );

    // Provider-restricted coupon from another provider is rejected.
    const otherCoupon = await createCoupon({
      code: `OTH${run}`.slice(0, 30),
      providerBusinessId: otherProvider.businessId,
    });
    await assert.rejects(
      () =>
        quoteCheckout(customerA, {
          providerBusinessId: provider.businessId,
          fulfillment: FulfillmentMode.PICKUP,
          couponCode: otherCoupon.code,
        }),
      /not valid for this provider/i
    );

    await clearCart(customerA);
  });

  it("places an order with snapshots, clears the cart, and is idempotent", async () => {
    await addItem(customerA, itemId, { quantity: 2 });
    await addItem(customerA, item2Id, { quantity: 1, serviceDate: futureDate(3) });

    const coupon = await createCoupon({ code: `ORD${run}`.slice(0, 30), discountValue: 10 });

    const result = await placeOrder(customerA, {
      providerBusinessId: provider.businessId,
      fulfillment: FulfillmentMode.DELIVERY,
      addressId,
      couponCode: coupon.code,
      idempotencyKey: `idem-${run}-1`,
      specialInstructions: "Less spicy please",
    });
    orderIds.push(result.order.id);

    assert.equal(result.duplicate, false);
    assert.equal(result.order.status, OrderStatus.PLACED);
    assert.equal(result.order.fulfillment, FulfillmentMode.DELIVERY);
    assert.equal(Number(result.order.subtotal), 320); // 2*120 + 80
    assert.equal(Number(result.order.deliveryFee), 40);
    assert.equal(Number(result.order.discountAmount), 32);
    assert.equal(Number(result.order.total), 328);
    assert.equal(result.order.items.length, 2);
    assert.equal(result.order.items[0].name, `Order Item ord-item-a-${run}`);
    assert.ok(result.order.addressSnapshot);
    assert.equal(result.order.statusHistory.length, 1);
    assert.equal(result.order.statusHistory[0].status, OrderStatus.PLACED);

    // Cart cleared after successful order.
    const cart = await getCart(customerA);
    assert.equal(cart.items.length, 0);

    // Replaying the same idempotency key returns the same order.
    const replay = await placeOrder(customerA, {
      providerBusinessId: provider.businessId,
      fulfillment: FulfillmentMode.DELIVERY,
      addressId,
      idempotencyKey: `idem-${run}-1`,
    });
    assert.equal(replay.duplicate, true);
    assert.equal(replay.order.id, result.order.id);

    // Snapshots are immutable: changing the food price does not alter the order.
    await prisma.foodItem.update({ where: { id: itemId }, data: { price: 999 } });
    const fresh = await getCustomerOrder(customerA, result.order.id);
    assert.equal(Number(fresh.items[0].unitPrice), 120);
    assert.equal(Number(fresh.total), Number(result.order.total));
    await prisma.foodItem.update({ where: { id: itemId }, data: { price: 120 } });

    // Coupon usage was recorded and counted.
    const usage = await prisma.couponUsage.findFirst({
      where: { orderId: result.order.id },
      include: { coupon: { select: { usedCount: true } } },
    });
    assert.ok(usage);
    assert.equal(usage.status, "USED");
    assert.equal(usage.coupon.usedCount, 1);
  });

  it("scopes customer order reads and supports filters", async () => {
    const listA = await listCustomerOrders(customerA, new URLSearchParams());
    assert.ok(listA.data.some((o) => o.orderNumber));

    // Customer B cannot see customer A's orders.
    const order = listA.data[0];
    await assert.rejects(() => getCustomerOrder(customerB, order.id), AuthError);
    await assert.rejects(() => getCustomerOrder(customerB, order.orderNumber), AuthError);

    const filtered = await listCustomerOrders(
      customerA,
      new URLSearchParams({ status: "PLACED", fulfillment: "DELIVERY" })
    );
    assert.ok(filtered.data.every((o) => o.status === "PLACED" && o.fulfillment === "DELIVERY"));

    const byNumber = await getCustomerOrder(customerA, order.orderNumber);
    assert.equal(byNumber.id, order.id);
  });

  it("enforces customer cancellation rules and reverts coupon usage", async () => {
    await addItem(customerA, itemId);
    const coupon = await createCoupon({ code: `CAN${run}`.slice(0, 30), discountValue: 5 });
    const placed = await placeOrder(customerA, {
      providerBusinessId: provider.businessId,
      fulfillment: FulfillmentMode.PICKUP,
      couponCode: coupon.code,
    });
    orderIds.push(placed.order.id);

    // Reason is required.
    await assert.rejects(
      () => cancelCustomerOrder(customerA, placed.order.id, {}),
      /reason/i
    );

    const cancelled = await cancelCustomerOrder(customerA, placed.order.id, {
      reason: "Changed my mind",
    });
    assert.equal(cancelled.status, OrderStatus.CANCELLED);
    assert.equal(cancelled.cancellationReason, "Changed my mind");
    assert.equal(cancelled.statusHistory.at(-1)?.status, OrderStatus.CANCELLED);

    // Coupon usage reverted.
    const usage = await prisma.couponUsage.findFirst({ where: { orderId: placed.order.id } });
    assert.equal(usage?.status, "REVERTED");
    const couponRow = await prisma.coupon.findUnique({ where: { id: coupon.id } });
    assert.equal(couponRow?.usedCount, 0);

    // Cannot cancel twice / terminal orders.
    await assert.rejects(
      () => cancelCustomerOrder(customerA, placed.order.id, { reason: "again" }),
      /cannot be cancelled/i
    );
  });

  it("scopes provider order access and enforces the lifecycle", async () => {
    // Fresh order for provider flow (pickup so READY -> DELIVERED is allowed).
    await addItem(customerA, itemId);
    const placed = await placeOrder(customerA, {
      providerBusinessId: provider.businessId,
      fulfillment: FulfillmentMode.PICKUP,
    });
    orderIds.push(placed.order.id);
    const orderId = placed.order.id;

    // Provider list contains the order; other provider does not.
    const mine = await listProviderOrders(provider.profileId, new URLSearchParams());
    assert.ok(mine.data.some((o) => o.id === orderId));
    const theirs = await listProviderOrders(otherProvider.profileId, new URLSearchParams());
    assert.ok(!theirs.data.some((o) => o.id === orderId));

    // Ownership: other provider cannot read or update the order.
    await assert.rejects(() => getProviderOrder(otherProvider.profileId, orderId), AuthError);
    await assert.rejects(
      () => updateProviderOrderStatus(otherProvider.profileId, otherProvider.userId, orderId, { status: "CONFIRMED" }),
      AuthError
    );

    // Invalid transition rejected.
    await assert.rejects(
      () => updateProviderOrderStatus(provider.profileId, provider.userId, orderId, { status: "DELIVERED" }),
      /cannot transition/i
    );

    // Rejection requires a reason.
    await assert.rejects(
      () => updateProviderOrderStatus(provider.profileId, provider.userId, orderId, { status: "CANCELLED" }),
      /reason/i
    );

    // Happy path: PLACED -> CONFIRMED -> PREPARING -> READY -> DELIVERED.
    for (const status of ["CONFIRMED", "PREPARING", "READY", "DELIVERED"]) {
      const res = await updateProviderOrderStatus(provider.profileId, provider.userId, orderId, { status });
      assert.equal(res.status, status);
    }

    const detail = await getProviderOrder(provider.profileId, orderId);
    assert.equal(detail.status, OrderStatus.DELIVERED);
    const statuses = detail.statusHistory.map((h) => h.status);
    assert.deepEqual(statuses.slice(0, 2), [OrderStatus.PLACED, OrderStatus.CONFIRMED]);
    assert.equal(statuses.at(-1), OrderStatus.DELIVERED);
    assert.equal(detail.statusHistory.length, 5);

    // Terminal orders cannot change.
    await assert.rejects(
      () => updateProviderOrderStatus(provider.profileId, provider.userId, orderId, { status: "CANCELLED", note: "x" }),
      /cannot be changed/i
    );
  });

  it("supports provider rejection with a reason", async () => {
    await addItem(customerA, item2Id);
    const placed = await placeOrder(customerA, {
      providerBusinessId: provider.businessId,
      fulfillment: FulfillmentMode.PICKUP,
    });
    orderIds.push(placed.order.id);

    const rejected = await updateProviderOrderStatus(provider.profileId, provider.userId, placed.order.id, {
      status: "CANCELLED",
      rejectionReason: "Kitchen closed for the day",
    });
    assert.equal(rejected.status, OrderStatus.CANCELLED);
    const detail = await getProviderOrder(provider.profileId, placed.order.id);
    assert.equal(detail.cancellationReason, "Kitchen closed for the day");
  });

  it("keeps admin order endpoints compatible with the lifecycle", async () => {
    await addItem(customerA, itemId);
    const placed = await placeOrder(customerA, {
      providerBusinessId: provider.businessId,
      fulfillment: FulfillmentMode.PICKUP,
    });
    orderIds.push(placed.order.id);

    const confirmed = await updateOrderStatus(placed.order.id, adminUserId, { status: "CONFIRMED" });
    assert.equal(confirmed.status, OrderStatus.CONFIRMED);

    // Same invalid jump as before is still rejected.
    await assert.rejects(() => updateOrderStatus(placed.order.id, adminUserId, { status: "DELIVERED" }));

    const detail = await getOrder(placed.order.id);
    assert.equal(detail.statusHistory.at(-1)?.status, OrderStatus.CONFIRMED);

    const list = await listOrders(new URLSearchParams({ status: "CONFIRMED" }));
    assert.ok(list.data.some((o) => o.id === placed.order.id));
  });

  it("does not allow orders from an empty or mixed cart", async () => {
    await assert.rejects(
      () =>
        placeOrder(customerB, {
          providerBusinessId: provider.businessId,
          fulfillment: FulfillmentMode.PICKUP,
        }),
      /cart is empty/i
    );
  });
});
