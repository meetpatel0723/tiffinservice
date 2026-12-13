import { prisma } from "@/lib/prisma";
import { badRequest, conflict, notFound } from "@/lib/auth/errors";
import { isRecord, str } from "@/lib/auth/validation";
import {
  FulfillmentMode,
  OrderStatus,
  type Prisma,
} from "@/generated/prisma/client";
import { parsePageParams } from "@/lib/customer/validation";
import { dateRangeParams, enumParam, searchString } from "@/lib/admin/shared";
import { syncSubscriptionMealsForOrder } from "@/lib/subscriptions/service";

const ORDER_STATUSES = new Set(Object.values(OrderStatus) as string[]);
const FULFILLMENT_MODES = new Set(Object.values(FulfillmentMode) as string[]);

/**
 * Provider-facing lifecycle. Rejection is expressed as CANCELLED with a
 * mandatory reason; REFUNDED is reserved for admin/payment flows.
 */
const PROVIDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PLACED: [OrderStatus.CONFIRMED, OrderStatus.CANCELLED],
  CONFIRMED: [OrderStatus.PREPARING, OrderStatus.CANCELLED],
  PREPARING: [OrderStatus.READY, OrderStatus.CANCELLED],
  READY: [OrderStatus.OUT_FOR_DELIVERY, OrderStatus.DELIVERED, OrderStatus.CANCELLED],
  OUT_FOR_DELIVERY: [OrderStatus.DELIVERED],
  DELIVERED: [],
  CANCELLED: [],
  REFUNDED: [],
};

const TERMINAL_STATUSES = new Set<OrderStatus>([
  OrderStatus.DELIVERED,
  OrderStatus.CANCELLED,
  OrderStatus.REFUNDED,
]);

const orderListSelect = {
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
  placedAt: true,
  estimatedReadyAt: true,
  cancelledAt: true,
  cancellationReason: true,
  customer: { select: { id: true, name: true, phone: true } },
  providerBusiness: { select: { id: true, slug: true, businessName: true } },
  _count: { select: { items: true } },
} as const;

const orderDetailSelect = {
  ...orderListSelect,
  addressSnapshot: true,
  specialInstructions: true,
  adminNotes: true,
  createdAt: true,
  updatedAt: true,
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
    select: {
      id: true,
      status: true,
      note: true,
      createdAt: true,
      changedBy: { select: { id: true, name: true } },
    },
  },
} as const;

function providerOrderWhere(
  providerProfileId: string,
  businessId?: string
): Prisma.OrderWhereInput {
  return {
    providerBusiness: {
      providerProfileId,
      ...(businessId ? { id: businessId } : {}),
    },
  };
}

export async function listProviderOrders(
  providerProfileId: string,
  searchParams: URLSearchParams,
  businessId?: string
) {
  const params = parsePageParams(searchParams);
  const status = enumParam(searchParams, "status", ORDER_STATUSES) as OrderStatus | undefined;
  const fulfillment = enumParam(searchParams, "fulfillment", FULFILLMENT_MODES) as
    | FulfillmentMode
    | undefined;
  const q = searchString(searchParams);
  const { from, to } = dateRangeParams(searchParams);

  const where = providerOrderWhere(providerProfileId, businessId);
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
      select: orderListSelect,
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

async function findOwnedOrder(providerProfileId: string, idOrNumber: string) {
  const order = await prisma.order.findFirst({
    where: {
      ...providerOrderWhere(providerProfileId),
      OR: [{ id: idOrNumber }, { orderNumber: idOrNumber }],
    },
    select: { id: true, status: true, fulfillment: true },
  });
  if (!order) throw notFound("Order not found");
  return order;
}

export async function getProviderOrder(providerProfileId: string, idOrNumber: string) {
  const order = await findOwnedOrder(providerProfileId, idOrNumber);
  return prisma.order.findUniqueOrThrow({
    where: { id: order.id },
    select: orderDetailSelect,
  });
}

export async function updateProviderOrderStatus(
  providerProfileId: string,
  actorUserId: string,
  idOrNumber: string,
  body: unknown
) {
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const statusValue = str(body.status).toUpperCase();
  if (!ORDER_STATUSES.has(statusValue)) throw badRequest("Invalid order status");
  const status = statusValue as OrderStatus;
  const note = str(body.note ?? body.rejectionReason ?? body.cancellationReason).slice(0, 500) || null;

  const order = await prisma.order.findFirst({
    where: {
      ...providerOrderWhere(providerProfileId),
      OR: [{ id: idOrNumber }, { orderNumber: idOrNumber }],
    },
    select: {
      id: true,
      status: true,
      fulfillment: true,
      providerBusiness: {
        select: { prepTimeMinutes: true, avgDeliveryTimeMinutes: true },
      },
    },
  });
  if (!order) throw notFound("Order not found");
  if (order.status === status) throw badRequest("Order is already in this status");
  if (TERMINAL_STATUSES.has(order.status)) {
    throw badRequest(`Order in status ${order.status} cannot be changed`);
  }

  const allowed = PROVIDER_TRANSITIONS[order.status] ?? [];
  if (!allowed.includes(status)) {
    throw badRequest(`Cannot transition order from ${order.status} to ${status}`);
  }

  // Fulfillment-mode constraints.
  if (status === OrderStatus.OUT_FOR_DELIVERY && order.fulfillment !== FulfillmentMode.DELIVERY) {
    throw badRequest("Only delivery orders can be out for delivery");
  }
  if (
    status === OrderStatus.DELIVERED &&
    order.status === OrderStatus.READY &&
    order.fulfillment !== FulfillmentMode.PICKUP
  ) {
    throw badRequest("Delivery orders must be out for delivery before completion");
  }
  if (status === OrderStatus.CANCELLED && !note) {
    throw badRequest("A reason is required when rejecting or cancelling an order");
  }

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.order.updateMany({
      where: { id: order.id, status: order.status },
      data: {
        status,
        ...(status === OrderStatus.CANCELLED
          ? { cancelledAt: new Date(), cancellationReason: note }
          : {}),
        ...(status === OrderStatus.CONFIRMED
          ? {
              estimatedReadyAt: new Date(
                Date.now() +
                  (order.providerBusiness.prepTimeMinutes +
                    (order.fulfillment === FulfillmentMode.DELIVERY
                      ? order.providerBusiness.avgDeliveryTimeMinutes
                      : 0)) *
                    60_000
              ),
            }
          : {}),
      },
    });
    if (result.count !== 1) throw conflict("Order status changed concurrently");

    await tx.orderStatusHistory.create({
      data: { orderId: order.id, status, note, changedById: actorUserId },
    });

    const fresh = await tx.order.findUniqueOrThrow({
      where: { id: order.id },
      select: { id: true, orderNumber: true, status: true, updatedAt: true },
    });
    return fresh;
  });

  // Keep linked subscription meals in sync with the order lifecycle.
  await syncSubscriptionMealsForOrder(order.id);
  return updated;
}
