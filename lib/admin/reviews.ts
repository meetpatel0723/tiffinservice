import { prisma } from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/auth/errors";
import { ReviewStatus } from "@/generated/prisma/client";
import { enumParam, parsePageParams, paginated, requireBody, searchString } from "@/lib/admin/shared";
import { optionalIntField, optionalStringField } from "@/lib/admin/shared";
import { isRecord } from "@/lib/auth/validation";

const REVIEW_STATUSES = new Set(Object.values(ReviewStatus) as string[]);

const reviewSelect = {
  id: true,
  rating: true,
  title: true,
  comment: true,
  status: true,
  providerReply: true,
  repliedAt: true,
  createdAt: true,
  updatedAt: true,
  customer: { select: { id: true, name: true, email: true } },
  providerBusiness: { select: { id: true, slug: true, businessName: true } },
  foodItem: { select: { id: true, name: true, slug: true } },
  order: { select: { id: true, orderNumber: true } },
  subscription: { select: { id: true, planName: true } },
} as const;

export async function listReviews(searchParams: URLSearchParams) {
  const params = parsePageParams(searchParams);
  const q = searchString(searchParams);
  const status = enumParam(searchParams, "status", REVIEW_STATUSES) as ReviewStatus | undefined;
  const rating = optionalIntField({ rating: searchParams.get("rating") }, "rating", { min: 1, max: 5 });
  const providerId = searchParams.get("providerId");
  const customerId = searchParams.get("customerId");

  const where: Record<string, unknown> = {};
  if (status) where.status = status;
  if (rating) where.rating = rating;
  if (providerId) where.providerBusinessId = providerId;
  if (customerId) where.customerId = customerId;
  if (q) {
    where.OR = [
      { comment: { contains: q, mode: "insensitive" } },
      { title: { contains: q, mode: "insensitive" } },
      { customer: { name: { contains: q, mode: "insensitive" } } },
      { providerBusiness: { businessName: { contains: q, mode: "insensitive" } } },
    ];
  }

  const [total, items] = await Promise.all([
    prisma.review.count({ where }),
    prisma.review.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: params.skip,
      take: params.take,
      select: reviewSelect,
    }),
  ]);
  return paginated(items, total, params);
}

export async function getReview(id: string) {
  const review = await prisma.review.findUnique({
    where: { id },
    select: {
      ...reviewSelect,
      repliedBy: { select: { id: true, name: true } },
    },
  });
  if (!review) throw notFound("Review not found");
  return review;
}

export async function moderateReview(id: string, body: unknown) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");

  const statusValue = String(body.status ?? "").toUpperCase();
  const allowed = new Set(["VISIBLE", "HIDDEN", "REJECTED", "PENDING"]);
  if (!allowed.has(statusValue)) throw badRequest("status must be VISIBLE, HIDDEN, REJECTED or PENDING");
  const status = statusValue as ReviewStatus;
  const reason = optionalStringField(body, "reason", 1000);

  const review = await prisma.review.findUnique({ where: { id }, select: { id: true, status: true } });
  if (!review) throw notFound("Review not found");
  if (["HIDDEN", "REJECTED"].includes(status) && !reason) {
    throw badRequest("A moderation reason is required when hiding or rejecting a review");
  }

  // The moderation reason is preserved in the admin activity log (recorded by the route).
  return prisma.review.update({
    where: { id: review.id },
    data: { status },
    select: reviewSelect,
  });
}
