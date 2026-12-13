import { prisma } from "@/lib/prisma";
import { notFound, badRequest } from "@/lib/auth/errors";
import { AccountStatus, UserRoleType } from "@/generated/prisma/client";
import { parsePageParams, paginated, searchString } from "@/lib/admin/shared";
import { optionalStringField, requireBody } from "@/lib/admin/shared";
import { isRecord } from "@/lib/auth/validation";

const ACCOUNT_STATUSES = new Set(["ACTIVE", "SUSPENDED", "DEACTIVATED"]);

const customerListSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  avatarUrl: true,
  status: true,
  createdAt: true,
  lastLoginAt: true,
  customerProfile: { select: { id: true, displayName: true } },
  _count: {
    select: {
      orders: true,
      subscriptions: true,
      addresses: true,
      reviews: true,
    },
  },
} as const;

export async function listCustomers(searchParams: URLSearchParams) {
  const params = parsePageParams(searchParams);
  const q = searchString(searchParams);
  const status = searchParams.get("status")?.toUpperCase();
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const fromDate = from ? new Date(from) : null;
  const toDate = to ? new Date(to) : null;
  if ((fromDate && Number.isNaN(fromDate.getTime())) || (toDate && Number.isNaN(toDate.getTime()))) {
    throw badRequest("Invalid date filter");
  }

  const where: Record<string, unknown> = {
    roles: { some: { role: UserRoleType.CUSTOMER } },
  };
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { email: { contains: q, mode: "insensitive" } },
      { phone: { contains: q } },
    ];
  }
  if (status && ACCOUNT_STATUSES.has(status)) where.status = status as AccountStatus;
  if (fromDate || toDate) {
    where.createdAt = {
      ...(fromDate ? { gte: fromDate } : {}),
      ...(toDate ? { lte: toDate } : {}),
    };
  }

  const [total, items] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: params.skip,
      take: params.take,
      select: customerListSelect,
    }),
  ]);

  const ids = items.map((item) => item.id);
  const spend = ids.length
    ? await prisma.order.groupBy({
        by: ["customerId"],
        where: { customerId: { in: ids } },
        _sum: { total: true },
      })
    : [];
  const spendMap = new Map(spend.map((row) => [row.customerId, row._sum.total]));

  return paginated(
    items.map((item) => ({
      ...item,
      totalSpent: spendMap.get(item.id) ?? null,
    })),
    total,
    params
  );
}

export async function getCustomer(id: string) {
  const user = await prisma.user.findFirst({
    where: { id, roles: { some: { role: UserRoleType.CUSTOMER } } },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      avatarUrl: true,
      status: true,
      emailVerifiedAt: true,
      phoneVerifiedAt: true,
      lastLoginAt: true,
      createdAt: true,
      updatedAt: true,
      roles: { select: { role: true } },
      customerProfile: {
        select: {
          id: true,
          displayName: true,
          dateOfBirth: true,
          defaultAddressId: true,
          dietaryPreferences: true,
          adminNotes: true,
        },
      },
      addresses: {
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
        select: {
          id: true,
          label: true,
          line1: true,
          line2: true,
          city: true,
          state: true,
          pincode: true,
          phone: true,
          isDefault: true,
          createdAt: true,
        },
      },
      _count: { select: { orders: true, subscriptions: true, reviews: true, complaints: true } },
    },
  });
  if (!user) throw notFound("Customer not found");

  const [recentOrders, recentSubscriptions, recentReviews] = await Promise.all([
    prisma.order.findMany({
      where: { customerId: user.id },
      orderBy: { placedAt: "desc" },
      take: 10,
      select: {
        id: true,
        orderNumber: true,
        status: true,
        total: true,
        serviceDate: true,
        placedAt: true,
        providerBusiness: { select: { id: true, businessName: true } },
      },
    }),
    prisma.subscription.findMany({
      where: { customerId: user.id },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        status: true,
        planName: true,
        totalAmount: true,
        startDate: true,
        endDate: true,
        providerBusiness: { select: { id: true, businessName: true } },
      },
    }),
    prisma.review.findMany({
      where: { customerId: user.id },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, rating: true, status: true, comment: true, createdAt: true },
    }),
  ]);

  return { ...user, recentOrders, recentSubscriptions, recentReviews };
}

export async function updateCustomer(id: string, body: unknown) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");

  const user = await prisma.user.findFirst({
    where: { id, roles: { some: { role: UserRoleType.CUSTOMER } } },
    select: { id: true, customerProfile: { select: { id: true } } },
  });
  if (!user) throw notFound("Customer not found");

  // Intentionally ignore passwordHash, roles, and email/phone to prevent privilege escalation.
  const name = optionalStringField(body, "name", 120);
  if (name === null) throw badRequest("name cannot be empty");
  const avatarUrl = optionalStringField(body, "avatarUrl", 500);
  const displayName = optionalStringField(body, "displayName", 120);
  const adminNotes = optionalStringField(body, "adminNotes", 2000);
  const statusValue = body.status;
  let status: AccountStatus | undefined;
  if (statusValue !== undefined) {
    const normalized = String(statusValue).toUpperCase();
    if (!ACCOUNT_STATUSES.has(normalized)) throw badRequest("status must be ACTIVE, SUSPENDED or DEACTIVATED");
    status = normalized as AccountStatus;
  }

  const profileData: Record<string, unknown> = {};
  if (displayName !== undefined) profileData.displayName = displayName;
  if (adminNotes !== undefined) profileData.adminNotes = adminNotes;

  return prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({
      where: { id: user.id },
      data: {
        ...(name !== undefined && name !== null ? { name } : {}),
        ...(avatarUrl !== undefined ? { avatarUrl } : {}),
        ...(status ? { status } : {}),
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        avatarUrl: true,
        status: true,
        updatedAt: true,
      },
    });
    if (Object.keys(profileData).length) {
      if (user.customerProfile) {
        await tx.customerProfile.update({ where: { id: user.customerProfile.id }, data: profileData });
      } else {
        await tx.customerProfile.create({
          data: { userId: user.id, ...(profileData as object) },
        });
      }
    }
    return updated;
  });
}
