import { prisma } from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/auth/errors";
import { OrderStatus } from "@/generated/prisma/client";
import {
  dateRangeParams,
  enumParam,
  parsePageParams,
  paginated,
  requireBody,
  searchString,
} from "@/lib/admin/shared";
import { optionalStringField } from "@/lib/admin/shared";
import { isRecord } from "@/lib/auth/validation";
import { syncSubscriptionMealsForOrder } from "@/lib/subscriptions/service";

const ORDER_STATUSES = new Set(Object.values(OrderStatus) as string[]);

const orderListSelect = {
  id: true,
  orderNumber: true,
  status: true,
  fulfillment: true,
  serviceDate: true,
  serviceTime: true,
  subtotal: true,
  deliveryFee: true,
  discountAmount: true,
  total: true,
  currency: true,
  placedAt: true,
  cancelledAt: true,
  customer: { select: { id: true, name: true, email: true, phone: true } },
  providerBusiness: { select: { id: true, slug: true, businessName: true } },
  _count: { select: { items: true } },
} as const;

export async function listOrders(searchParams: URLSearchParams) {
  const params = parsePageParams(searchParams);
  const q = searchString(searchParams);
  const status = enumParam(searchParams, "status", ORDER_STATUSES) as OrderStatus | undefined;
  const { from, to } = dateRangeParams(searchParams);
  const providerId = searchParams.get("providerId");
  const customerId = searchParams.get("customerId");

  const where: Record<string, unknown> = {};
  if (status) where.status = status;
  if (providerId) where.providerBusinessId = providerId;
  if (customerId) where.customerId = customerId;
  if (from || to) {
    where.placedAt = {
      ...(from ? { gte: from } : {}),
      ...(to ? { lte: to } : {}),
    };
  }
  if (q) {
    where.OR = [
      { orderNumber: { contains: q, mode: "insensitive" } },
      { customer: { OR: [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { phone: { contains: q } },
      ] } },
      { providerBusiness: { businessName: { contains: q, mode: "insensitive" } } },
    ];
  }

  const [total, items] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where,
      orderBy: { placedAt: "desc" },
      skip: params.skip,
      take: params.take,
      select: orderListSelect,
    }),
  ]);
  return paginated(items, total, params);
}

export async function getOrder(id: string) {
  const order = await prisma.order.findUnique({
    where: { id },
    select: {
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
      commissionAmount: true,
      providerEarningAmount: true,
      currency: true,
      specialInstructions: true,
      adminNotes: true,
      cancelledAt: true,
      cancellationReason: true,
      estimatedReadyAt: true,
      placedAt: true,
      createdAt: true,
      updatedAt: true,
      customer: { select: { id: true, name: true, email: true, phone: true } },
      providerBusiness: { select: { id: true, slug: true, businessName: true, city: true } },
      subscription: { select: { id: true, planName: true, status: true } },
      address: {
        select: { id: true, label: true, line1: true, line2: true, city: true, state: true, pincode: true },
      },
      items: {
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          name: true,
          description: true,
          unitPrice: true,
          quantity: true,
          mealType: true,
          serviceDate: true,
          imageUrl: true,
          foodType: true,
          notes: true,
          foodItem: { select: { id: true, slug: true } },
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
    },
  });
  if (!order) throw notFound("Order not found");
  return order;
}

const ADMIN_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PLACED: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PREPARING", "CANCELLED"],
  PREPARING: ["READY", "CANCELLED"],
  READY: ["OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"],
  OUT_FOR_DELIVERY: ["DELIVERED", "CANCELLED"],
  DELIVERED: [],
  CANCELLED: [],
  REFUNDED: [],
};

export async function updateOrderStatus(id: string, adminUserId: string, body: unknown) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");

  const statusValue = String(body.status ?? "").toUpperCase();
  if (!ORDER_STATUSES.has(statusValue)) throw badRequest("Invalid order status");
  const status = statusValue as OrderStatus;
  const note = optionalStringField(body, "note", 500);
  const adminNotes = optionalStringField(body, "adminNotes", 2000);

  const order = await prisma.order.findUnique({ where: { id }, select: { id: true, status: true } });
  if (!order) throw notFound("Order not found");
  if (order.status === status) throw badRequest("Order is already in this status");

  const allowed = ADMIN_TRANSITIONS[order.status] ?? [];
  // Admins may also move an order to REFUNDED from any non-terminal paid state.
  const isRefund = status === OrderStatus.REFUNDED;
  const terminalForRefund: OrderStatus[] = [OrderStatus.CANCELLED, OrderStatus.REFUNDED];
  if (!allowed.includes(status) && !(isRefund && !terminalForRefund.includes(order.status))) {
    throw badRequest(`Cannot transition order from ${order.status} to ${status}`);
  }
  if (isRefund && !note) throw badRequest("A note is required when refunding an order");

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.order.update({
      where: { id: order.id },
      data: {
        status,
        ...(adminNotes !== undefined ? { adminNotes } : {}),
        ...(status === OrderStatus.CANCELLED || status === OrderStatus.REFUNDED ? { cancelledAt: new Date() } : {}),
        ...(status === OrderStatus.CANCELLED && note ? { cancellationReason: note } : {}),
      },
      select: { id: true, orderNumber: true, status: true, updatedAt: true },
    });
    await tx.orderStatusHistory.create({
      data: { orderId: order.id, status, note: note ?? null, changedById: adminUserId },
    });
    return result;
  });

  // Keep linked subscription meals in sync with the order lifecycle.
  await syncSubscriptionMealsForOrder(order.id);
  return updated;
}
