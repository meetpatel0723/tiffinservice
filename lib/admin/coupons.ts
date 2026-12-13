import { prisma } from "@/lib/prisma";
import { badRequest, conflict, notFound } from "@/lib/auth/errors";
import { CouponDiscountType, CouponStatus } from "@/generated/prisma/client";
import { dateField, enumField, enumParam, optionalIntField, optionalMoneyField, optionalStringField, parsePageParams, paginated, requireBody, searchString } from "@/lib/admin/shared";
import { isRecord, str } from "@/lib/auth/validation";

const COUPON_STATUSES = new Set(Object.values(CouponStatus) as string[]);
const DISCOUNT_TYPES = new Set(Object.values(CouponDiscountType) as string[]);

const couponSelect = {
  id: true,
  code: true,
  title: true,
  description: true,
  discountType: true,
  discountValue: true,
  minOrderAmount: true,
  maxDiscountAmount: true,
  usageLimit: true,
  usedCount: true,
  startDate: true,
  endDate: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  providerBusiness: { select: { id: true, slug: true, businessName: true } },
  createdBy: { select: { id: true, name: true, email: true } },
  _count: { select: { usages: true } },
} as const;

export async function listCoupons(searchParams: URLSearchParams) {
  const params = parsePageParams(searchParams);
  const q = searchString(searchParams);
  const status = enumParam(searchParams, "status", COUPON_STATUSES) as CouponStatus | undefined;
  const providerId = searchParams.get("providerId");

  const where: Record<string, unknown> = {};
  if (status) where.status = status;
  if (providerId) where.providerBusinessId = providerId;
  if (q) {
    where.OR = [
      { code: { contains: q, mode: "insensitive" } },
      { title: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
    ];
  }

  const [total, items] = await Promise.all([
    prisma.coupon.count({ where }),
    prisma.coupon.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: params.skip,
      take: params.take,
      select: couponSelect,
    }),
  ]);
  return paginated(items, total, params);
}

export async function getCoupon(id: string) {
  const coupon = await prisma.coupon.findUnique({ where: { id }, select: couponSelect });
  if (!coupon) throw notFound("Coupon not found");
  return coupon;
}

function validateCouponFields(input: {
  discountType: CouponDiscountType;
  discountValue: number;
  minOrderAmount: number | null;
  maxDiscountAmount: number | null;
  usageLimit: number | null;
  usedCount: number;
  startDate: Date | null;
  endDate: Date | null;
}) {
  if (input.discountType === CouponDiscountType.PERCENT) {
    if (input.discountValue <= 0 || input.discountValue > 100) {
      throw badRequest("Percent discount value must be between 0 and 100");
    }
  } else if (input.discountValue <= 0) {
    throw badRequest("Flat discount value must be greater than 0");
  }
  if (input.minOrderAmount !== null && input.minOrderAmount < 0) {
    throw badRequest("minOrderAmount cannot be negative");
  }
  if (input.maxDiscountAmount !== null && input.maxDiscountAmount < 0) {
    throw badRequest("maxDiscountAmount cannot be negative");
  }
  if (input.usageLimit !== null && input.usageLimit < input.usedCount) {
    throw badRequest("usageLimit cannot be less than the number of times the coupon has been used");
  }
  if (input.startDate && input.endDate && input.endDate <= input.startDate) {
    throw badRequest("endDate must be after startDate");
  }
}

export async function createCoupon(body: unknown, createdById: string) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");

  const code = str(body.code).toUpperCase();
  if (!/^[A-Z0-9_-]{3,40}$/.test(code)) {
    throw badRequest("code must be 3-40 characters using letters, numbers, hyphens or underscores");
  }
  const discountType = enumField(body, "discountType", DISCOUNT_TYPES, { required: true }) as CouponDiscountType;
  if (!discountType) throw badRequest("discountType is required (PERCENT or FLAT)");
  const discountValue = optionalMoneyField(body, "discountValue");
  if (discountValue === undefined || discountValue === null) throw badRequest("discountValue is required");
  const minOrderAmount = optionalMoneyField(body, "minOrderAmount") ?? 0;
  const maxDiscountAmount = optionalMoneyField(body, "maxDiscountAmount");
  const usageLimit = optionalIntField(body, "usageLimit", { min: 1, max: 1000000 });
  const startDate = dateField(body, "startDate") ?? null;
  const endDate = dateField(body, "endDate") ?? null;
  const title = optionalStringField(body, "title", 160);
  const description = optionalStringField(body, "description", 1000);

  let providerBusinessId: string | null = null;
  const providerValue = str(body.providerBusinessId);
  if (providerValue) {
    const provider = await prisma.providerBusiness.findFirst({
      where: { OR: [{ id: providerValue }, { slug: providerValue }], deletedAt: null },
      select: { id: true },
    });
    if (!provider) throw badRequest("providerBusinessId does not reference an existing provider");
    providerBusinessId = provider.id;
  }

  validateCouponFields({
    discountType,
    discountValue,
    minOrderAmount,
    maxDiscountAmount: maxDiscountAmount ?? null,
    usageLimit: usageLimit ?? null,
    usedCount: 0,
    startDate,
    endDate,
  });

  const existing = await prisma.coupon.findUnique({ where: { code }, select: { id: true } });
  if (existing) throw conflict("A coupon with this code already exists");

  return prisma.coupon.create({
    data: {
      code,
      title,
      description,
      discountType,
      discountValue,
      minOrderAmount,
      maxDiscountAmount: maxDiscountAmount ?? null,
      usageLimit: usageLimit ?? null,
      startDate,
      endDate,
      providerBusinessId,
      createdById,
      status: CouponStatus.ACTIVE,
    },
    select: couponSelect,
  });
}

export async function updateCoupon(id: string, body: unknown) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");

  const existing = await prisma.coupon.findUnique({
    where: { id },
    select: { id: true, code: true, discountType: true, discountValue: true, minOrderAmount: true, maxDiscountAmount: true, usageLimit: true, usedCount: true, startDate: true, endDate: true },
  });
  if (!existing) throw notFound("Coupon not found");

  const merged = {
    discountType: (enumField(body, "discountType", DISCOUNT_TYPES) as CouponDiscountType | undefined) ?? existing.discountType,
    discountValue: optionalMoneyField(body, "discountValue") ?? Number(existing.discountValue),
    minOrderAmount: optionalMoneyField(body, "minOrderAmount") ?? Number(existing.minOrderAmount),
    maxDiscountAmount:
      body.maxDiscountAmount === undefined
        ? existing.maxDiscountAmount === null ? null : Number(existing.maxDiscountAmount)
        : optionalMoneyField(body, "maxDiscountAmount") ?? null,
    usageLimit:
      body.usageLimit === undefined
        ? existing.usageLimit
        : optionalIntField(body, "usageLimit", { min: 1, max: 1000000 }) ?? null,
    usedCount: existing.usedCount,
    startDate: body.startDate === undefined ? existing.startDate : dateField(body, "startDate") ?? null,
    endDate: body.endDate === undefined ? existing.endDate : dateField(body, "endDate") ?? null,
  };

  validateCouponFields(merged);

  const data: Record<string, unknown> = {};
  const code = str(body.code).toUpperCase();
  if (code) {
    if (!/^[A-Z0-9_-]{3,40}$/.test(code)) throw badRequest("Invalid coupon code format");
    if (code !== existing.code) {
      const clash = await prisma.coupon.findUnique({ where: { code }, select: { id: true } });
      if (clash) throw conflict("A coupon with this code already exists");
      data.code = code;
    }
  }
  const title = optionalStringField(body, "title", 160);
  if (title !== undefined) data.title = title;
  const description = optionalStringField(body, "description", 1000);
  if (description !== undefined) data.description = description;
  if (body.discountType !== undefined) data.discountType = merged.discountType;
  if (body.discountValue !== undefined) data.discountValue = merged.discountValue;
  if (body.minOrderAmount !== undefined) data.minOrderAmount = merged.minOrderAmount;
  if (body.maxDiscountAmount !== undefined) data.maxDiscountAmount = merged.maxDiscountAmount;
  if (body.usageLimit !== undefined) data.usageLimit = merged.usageLimit;
  if (body.startDate !== undefined) data.startDate = merged.startDate;
  if (body.endDate !== undefined) data.endDate = merged.endDate;

  if (body.status !== undefined) {
    const status = String(body.status).toUpperCase();
    if (!COUPON_STATUSES.has(status)) throw badRequest("Invalid coupon status");
    data.status = status as CouponStatus;
  }
  if (body.providerBusinessId !== undefined) {
    const providerValue = str(body.providerBusinessId);
    if (!providerValue) {
      data.providerBusinessId = null;
    } else {
      const provider = await prisma.providerBusiness.findFirst({
        where: { OR: [{ id: providerValue }, { slug: providerValue }], deletedAt: null },
        select: { id: true },
      });
      if (!provider) throw badRequest("providerBusinessId does not reference an existing provider");
      data.providerBusinessId = provider.id;
    }
  }

  if (Object.keys(data).length === 0) throw badRequest("No updatable fields provided");

  return prisma.coupon.update({ where: { id: existing.id }, data, select: couponSelect });
}
