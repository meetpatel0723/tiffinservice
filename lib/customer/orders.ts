import { prisma } from "@/lib/prisma";
import { badRequest, conflict, notFound } from "@/lib/auth/errors";
import { isRecord, str } from "@/lib/auth/validation";
import {
  CouponUsageStatus,
  FulfillmentMode,
  OrderStatus,
  type Prisma,
} from "@/generated/prisma/client";
import {
  assertMenuAvailability,
  generateOrderNumber,
  getOrderableFoodItem,
} from "@/lib/customer/cart";
import {
  computePricing,
  loadValidatedCart,
  parseCheckoutInput,
  type AddressSnapshot,
} from "@/lib/customer/checkout";
import { parsePageParams } from "@/lib/customer/validation";
import { dateRangeParams, enumParam, searchString } from "@/lib/admin/shared";

const ORDER_STATUSES = new Set(Object.values(OrderStatus) as string[]);
const FULFILLMENT_MODES = new Set(Object.values(FulfillmentMode) as string[]);

const CUSTOMER_CANCELLABLE: OrderStatus[] = [
  OrderStatus.PLACED,
  OrderStatus.CONFIRMED,
  OrderStatus.PREPARING,
];

const orderDetailSelect = {
  id: true,
  orderNumber: true,
  status: true,
  fulfillment: true,
  serviceDate: true,
  serviceTime: true,
  addressSnapshot: true,
  subtotal: true,
  deliveryFee: true,
  tax: true,
  discountAmount: true,
  total: true,
  currency: true,
  specialInstructions: true,
  cancelledAt: true,
  cancellationReason: true,
  estimatedReadyAt: true,
  placedAt: true,
  createdAt: true,
  updatedAt: true,
  customer: { select: { id: true, name: true, phone: true } },
  providerBusiness: {
    select: {
      id: true,
      slug: true,
      businessName: true,
      phone: true,
      whatsapp: true,
      city: true,
      addressLine1: true,
      prepTimeMinutes: true,
      avgDeliveryTimeMinutes: true,
    },
  },
  address: {
    select: { id: true, label: true, line1: true, line2: true, city: true, state: true, pincode: true },
  },
  items: {
    orderBy: { sortOrder: "asc" },
    select: {
      id: true,
      foodItemId: true,
      name: true,
      description: true,
      unitPrice: true,
      quantity: true,
      mealType: true,
      serviceDate: true,
      imageUrl: true,
      foodType: true,
      notes: true,
    },
  },
  statusHistory: {
    orderBy: { createdAt: "asc" },
    select: { id: true, status: true, note: true, createdAt: true },
  },
  payments: {
    select: {
      id: true,
      paymentNumber: true,
      amount: true,
      currency: true,
      method: true,
      status: true,
      paidAt: true,
      createdAt: true,
    },
  },
  couponUsages: {
    select: {
      id: true,
      discountAmount: true,
      status: true,
      usedAt: true,
      coupon: { select: { id: true, code: true, discountType: true, discountValue: true } },
    },
  },
} as const;

async function getOrderDetail(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: orderDetailSelect,
  });
  if (!order) throw notFound("Order not found");
  return order;
}

function isUniqueViolation(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: string }).code === "P2002"
  );
}

export async function placeOrder(userId: string, body: unknown) {
  const input = parseCheckoutInput(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");

  const idempotencyKey =
    body.idempotencyKey === undefined || body.idempotencyKey === null
      ? null
      : str(body.idempotencyKey).slice(0, 120) || null;
  const serviceTime =
    body.serviceTime === undefined || body.serviceTime === null
      ? null
      : str(body.serviceTime).slice(0, 60) || null;
  const specialInstructions =
    body.specialInstructions === undefined || body.specialInstructions === null
      ? null
      : str(body.specialInstructions).slice(0, 1000) || null;

  if (idempotencyKey) {
    const existing = await prisma.order.findUnique({
      where: { idempotencyKey },
      select: { id: true, customerId: true },
    });
    if (existing) {
      if (existing.customerId !== userId) throw conflict("Idempotency key already used");
      return { order: await getOrderDetail(existing.id), duplicate: true };
    }
  }

  const created = await prisma
    .$transaction(async (tx) => {
      const loaded = await loadValidatedCart(tx, userId, input.providerBusinessId);

      // Revalidate menu/date availability for every cart line at order time.
      for (const item of loaded.items) {
        const cartLine = await tx.cartItem.findUnique({
          where: { id: item.id },
          select: { mealType: true, serviceDate: true },
        });
        if (!cartLine) throw badRequest("Cart changed while placing the order");
        await assertMenuAvailability(tx, {
          providerBusinessId: input.providerBusinessId,
          serviceDate: cartLine.serviceDate,
          mealType: cartLine.mealType,
          foodItemId: item.foodItemId,
        });
        // Ensure the food item still supports the requested meal type.
        const foodItem = await getOrderableFoodItem(tx, item.foodItemId);
        if (
          foodItem.availableMealTypes.length > 0 &&
          !foodItem.availableMealTypes.includes(cartLine.mealType)
        ) {
          throw badRequest(`Food item does not support ${cartLine.mealType.toLowerCase()} meals`);
        }
      }

      let address: AddressSnapshot | null = null;
      if (input.fulfillment === FulfillmentMode.DELIVERY) {
        if (!input.addressId) throw badRequest("addressId is required for delivery orders");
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
      }

      const pricing = await computePricing(tx, {
        loaded,
        fulfillment: input.fulfillment,
        address,
        couponCode: input.couponCode,
      });

      // Reserve coupon usage atomically inside the transaction.
      if (pricing.coupon) {
        const claimed = await tx.coupon.updateMany({
          where: {
            id: pricing.coupon.id,
            ...(pricing.coupon.usageLimit !== null
              ? { usedCount: { lt: pricing.coupon.usageLimit } }
              : {}),
          },
          data: { usedCount: { increment: 1 } },
        });
        if (claimed.count !== 1) throw conflict("Coupon usage limit reached");
      }

      const serviceDate = loaded.items.reduce(
        (min, item) => (item.serviceDate.getTime() < min.getTime() ? item.serviceDate : min),
        loaded.items[0].serviceDate
      );

      const estimatedReadyAt = new Date(
        Date.now() +
          (loaded.business.prepTimeMinutes +
            (input.fulfillment === FulfillmentMode.DELIVERY
              ? loaded.business.avgDeliveryTimeMinutes
              : 0)) *
            60_000
      );

      let order;
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          order = await tx.order.create({
            data: {
              orderNumber: generateOrderNumber(),
              idempotencyKey,
              customerId: userId,
              providerBusinessId: input.providerBusinessId,
              fulfillment: input.fulfillment,
              status: OrderStatus.PLACED,
              serviceDate,
              serviceTime,
              addressId: address?.id ?? null,
              addressSnapshot: address ? (address as unknown as Prisma.InputJsonValue) : undefined,
              subtotal: pricing.subtotal,
              deliveryFee: pricing.deliveryFee,
              tax: pricing.tax,
              discountAmount: pricing.discountAmount,
              total: pricing.total,
              currency: pricing.currency,
              specialInstructions,
              estimatedReadyAt,
              items: {
                create: loaded.items.map((item, index) => ({
                  foodItemId: item.foodItemId,
                  name: item.name,
                  description: item.description,
                  unitPrice: item.unitPrice,
                  quantity: item.quantity,
                  mealType: item.mealType,
                  serviceDate: item.serviceDate,
                  imageUrl: item.imageUrl,
                  foodType: item.foodType ?? undefined,
                  notes: item.specialInstructions,
                  sortOrder: index,
                })),
              },
              statusHistory: {
                create: { status: OrderStatus.PLACED, note: "Order placed", changedById: userId },
              },
              ...(pricing.coupon
                ? {
                    couponUsages: {
                      create: {
                        couponId: pricing.coupon.id,
                        customerId: userId,
                        discountAmount: pricing.discountAmount,
                        currency: pricing.currency,
                        status: CouponUsageStatus.USED,
                      },
                    },
                  }
                : {}),
            },
            select: { id: true },
          });
          break;
        } catch (error) {
          if (isUniqueViolation(error) && attempt < 4) continue;
          throw error;
        }
      }
      if (!order) throw conflict("Could not generate a unique order number");

      await tx.cartItem.deleteMany({ where: { cartId: loaded.cartId } });
      return order.id;
    })
    .catch(async (error) => {
      // Idempotency-key race: another request created the order first.
      if (idempotencyKey && isUniqueViolation(error)) {
        const existing = await prisma.order.findUnique({
          where: { idempotencyKey },
          select: { id: true, customerId: true },
        });
        if (existing && existing.customerId === userId) {
          return { id: existing.id, duplicate: true as const };
        }
      }
      throw error;
    });

  if (typeof created === "object" && created !== null && "duplicate" in created) {
    return { order: await getOrderDetail(created.id), duplicate: true };
  }
  return { order: await getOrderDetail(created as string), duplicate: false };
}

export async function listCustomerOrders(userId: string, searchParams: URLSearchParams) {
  const params = parsePageParams(searchParams);
  const status = enumParam(searchParams, "status", ORDER_STATUSES) as OrderStatus | undefined;
  const fulfillment = enumParam(searchParams, "fulfillment", FULFILLMENT_MODES) as
    | FulfillmentMode
    | undefined;
  const q = searchString(searchParams);
  const { from, to } = dateRangeParams(searchParams);

  const where: Prisma.OrderWhereInput = { customerId: userId };
  if (status) where.status = status;
  if (fulfillment) where.fulfillment = fulfillment;
  if (q) where.orderNumber = { contains: q, mode: "insensitive" };
  if (from || to) {
    where.serviceDate = {
      ...(from ? { gte: from } : {}),
      ...(to ? { lte: to } : {}),
    };
  }

  const [total, items] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where,
      orderBy: { placedAt: "desc" },
      skip: params.skip,
      take: params.pageSize,
      select: {
        id: true,
        orderNumber: true,
        status: true,
        fulfillment: true,
        serviceDate: true,
        serviceTime: true,
        subtotal: true,
        deliveryFee: true,
        tax: true,
        discountAmount: true,
        total: true,
        currency: true,
        cancelledAt: true,
        cancellationReason: true,
        estimatedReadyAt: true,
        placedAt: true,
        providerBusiness: { select: { id: true, slug: true, businessName: true } },
        _count: { select: { items: true } },
      },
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

async function findCustomerOrder(userId: string, idOrNumber: string) {
  const order = await prisma.order.findFirst({
    where: { customerId: userId, OR: [{ id: idOrNumber }, { orderNumber: idOrNumber }] },
    select: { id: true, status: true },
  });
  if (!order) throw notFound("Order not found");
  return order;
}

export async function getCustomerOrder(userId: string, idOrNumber: string) {
  const order = await findCustomerOrder(userId, idOrNumber);
  return getOrderDetail(order.id);
}

export async function cancelCustomerOrder(userId: string, idOrNumber: string, body: unknown) {
  const input = isRecord(body) ? body : {};
  const reason = str(input.reason ?? input.cancellationReason).slice(0, 500);
  if (!reason) throw badRequest("A cancellation reason is required");

  const order = await findCustomerOrder(userId, idOrNumber);
  if (!CUSTOMER_CANCELLABLE.includes(order.status)) {
    throw badRequest(`Order cannot be cancelled in status ${order.status}`);
  }

  await prisma.$transaction(async (tx) => {
    const updated = await tx.order.updateMany({
      where: { id: order.id, status: { in: CUSTOMER_CANCELLABLE } },
      data: {
        status: OrderStatus.CANCELLED,
        cancelledAt: new Date(),
        cancellationReason: reason,
      },
    });
    if (updated.count !== 1) throw conflict("Order status changed; cancellation rejected");

    await tx.orderStatusHistory.create({
      data: {
        orderId: order.id,
        status: OrderStatus.CANCELLED,
        note: reason,
        changedById: userId,
      },
    });

    // Revert coupon usage for the cancelled order.
    const usages = await tx.couponUsage.findMany({
      where: { orderId: order.id, status: CouponUsageStatus.USED },
      select: { id: true, couponId: true, discountAmount: true },
    });
    for (const usage of usages) {
      await tx.couponUsage.update({
        where: { id: usage.id },
        data: { status: CouponUsageStatus.REVERTED },
      });
      await tx.coupon.updateMany({
        where: { id: usage.couponId, usedCount: { gt: 0 } },
        data: { usedCount: { decrement: 1 } },
      });
    }
  });

  return getOrderDetail(order.id);
}
