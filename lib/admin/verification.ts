import { prisma } from "@/lib/prisma";
import { badRequest, conflict, notFound } from "@/lib/auth/errors";
import {
  ProviderDocumentStatus,
  ProviderStatus,
  ProviderVerificationStatus,
} from "@/generated/prisma/client";
import { parsePageParams, paginated } from "@/lib/admin/shared";
import { optionalStringField, requireBody } from "@/lib/admin/shared";
import { isRecord } from "@/lib/auth/validation";

const VERIFICATION_STATUSES = new Set([
  "UNSUBMITTED",
  "PENDING",
  "VERIFIED",
  "REJECTED",
  "INFO_REQUESTED",
]);

const verificationSelect = {
  id: true,
  status: true,
  submittedAt: true,
  reviewedAt: true,
  reviewedById: true,
  rejectionReason: true,
  infoRequestedNotes: true,
  internalNotes: true,
  createdAt: true,
  updatedAt: true,
} as const;

export async function listVerificationRequests(searchParams: URLSearchParams) {
  const params = parsePageParams(searchParams);
  const statusParam = searchParams.get("status")?.toUpperCase();
  const status =
    statusParam && VERIFICATION_STATUSES.has(statusParam)
      ? (statusParam as ProviderVerificationStatus)
      : ProviderVerificationStatus.PENDING;

  const where = { status };
  const [total, items] = await Promise.all([
    prisma.providerVerification.count({ where }),
    prisma.providerVerification.findMany({
      where,
      orderBy: [{ submittedAt: "asc" }, { createdAt: "asc" }],
      skip: params.skip,
      take: params.take,
      select: {
        ...verificationSelect,
        providerBusiness: {
          select: {
            id: true,
            slug: true,
            businessName: true,
            businessType: true,
            city: true,
            state: true,
            pincode: true,
            status: true,
            isPublished: true,
            createdAt: true,
            providerProfile: {
              select: {
                id: true,
                displayName: true,
                phone: true,
                user: { select: { id: true, name: true, email: true, phone: true } },
              },
            },
            _count: { select: { documents: true, foodItems: true } },
          },
        },
        reviewedBy: { select: { id: true, name: true, email: true } },
      },
    }),
  ]);

  return paginated(items, total, params);
}

export async function getVerificationRequest(idOrSlug: string) {
  const business = await prisma.providerBusiness.findFirst({
    where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }], deletedAt: null },
    select: {
      id: true,
      slug: true,
      businessName: true,
      businessType: true,
      status: true,
      isPublished: true,
      description: true,
      addressLine1: true,
      addressLine2: true,
      city: true,
      state: true,
      pincode: true,
      phone: true,
      whatsapp: true,
      establishedYear: true,
      homeCook: true,
      createdAt: true,
      providerProfile: {
        select: {
          id: true,
          displayName: true,
          phone: true,
          whatsapp: true,
          status: true,
          onboardingCompleted: true,
          user: { select: { id: true, name: true, email: true, phone: true, createdAt: true } },
        },
      },
      verification: { select: { ...verificationSelect, reviewedBy: { select: { id: true, name: true, email: true } } } },
      documents: {
        orderBy: [{ type: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          type: true,
          title: true,
          fileUrl: true,
          storageKey: true,
          mimeType: true,
          fileSize: true,
          status: true,
          rejectionReason: true,
          reviewedAt: true,
          reviewedById: true,
          createdAt: true,
        },
      },
      subscriptionPlans: {
        where: { deletedAt: null },
        select: { id: true, name: true, slug: true, price: true, isPublished: true, isActive: true },
      },
      _count: { select: { foodItems: true, orders: true, serviceAreas: true } },
    },
  });
  if (!business) throw notFound("Provider business not found");
  return business;
}

async function getVerifiableBusiness(idOrSlug: string) {
  const business = await prisma.providerBusiness.findFirst({
    where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }], deletedAt: null },
    select: { id: true, slug: true, status: true, verification: { select: { id: true, status: true } } },
  });
  if (!business) throw notFound("Provider business not found");
  return business;
}

function assertPending(verificationStatus: ProviderVerificationStatus | undefined) {
  if (verificationStatus !== ProviderVerificationStatus.PENDING) {
    throw conflict("Only verifications in PENDING status can be reviewed");
  }
}

export async function approveProvider(idOrSlug: string, adminUserId: string, body: unknown) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const internalNotes = optionalStringField(body, "internalNotes", 2000);

  const business = await getVerifiableBusiness(idOrSlug);
  if (!business.verification) throw conflict("No verification request exists for this provider");
  assertPending(business.verification.status);

  const now = new Date();
  return prisma.$transaction(async (tx) => {
    await tx.providerVerification.update({
      where: { id: business.verification!.id },
      data: {
        status: ProviderVerificationStatus.VERIFIED,
        reviewedAt: now,
        reviewedById: adminUserId,
        rejectionReason: null,
        infoRequestedNotes: null,
        ...(internalNotes !== undefined ? { internalNotes } : {}),
      },
    });
    await tx.providerDocument.updateMany({
      where: {
        providerBusinessId: business.id,
        status: { in: [ProviderDocumentStatus.UPLOADED, ProviderDocumentStatus.UNDER_REVIEW] },
      },
      data: { status: ProviderDocumentStatus.APPROVED, reviewedById: adminUserId, reviewedAt: now },
    });
    return tx.providerBusiness.update({
      where: { id: business.id },
      data: { status: ProviderStatus.APPROVED, isPublished: true, publishedAt: now },
      select: { id: true, slug: true, businessName: true, status: true, isPublished: true },
    });
  });
}

export async function rejectProvider(idOrSlug: string, adminUserId: string, body: unknown) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const reason = optionalStringField(body, "reason", 1000);
  const internalNotes = optionalStringField(body, "internalNotes", 2000);
  if (!reason) throw badRequest("A rejection reason is required");

  const business = await getVerifiableBusiness(idOrSlug);
  if (!business.verification) throw conflict("No verification request exists for this provider");
  assertPending(business.verification.status);

  const now = new Date();
  return prisma.$transaction(async (tx) => {
    await tx.providerVerification.update({
      where: { id: business.verification!.id },
      data: {
        status: ProviderVerificationStatus.REJECTED,
        reviewedAt: now,
        reviewedById: adminUserId,
        rejectionReason: reason,
        ...(internalNotes !== undefined ? { internalNotes } : {}),
      },
    });
    await tx.providerDocument.updateMany({
      where: {
        providerBusinessId: business.id,
        status: { in: [ProviderDocumentStatus.UPLOADED, ProviderDocumentStatus.UNDER_REVIEW] },
      },
      data: { status: ProviderDocumentStatus.REJECTED, reviewedById: adminUserId, reviewedAt: now },
    });
    return tx.providerBusiness.update({
      where: { id: business.id },
      data: { status: ProviderStatus.REJECTED, isPublished: false },
      select: { id: true, slug: true, businessName: true, status: true, isPublished: true },
    });
  });
}

export async function requestVerificationInfo(idOrSlug: string, adminUserId: string, body: unknown) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const notes = optionalStringField(body, "notes", 2000);
  const internalNotes = optionalStringField(body, "internalNotes", 2000);
  if (!notes) throw badRequest("Notes describing the requested information are required");

  const business = await getVerifiableBusiness(idOrSlug);
  if (!business.verification) throw conflict("No verification request exists for this provider");
  assertPending(business.verification.status);

  return prisma.providerVerification.update({
    where: { id: business.verification.id },
    data: {
      status: ProviderVerificationStatus.INFO_REQUESTED,
      reviewedAt: new Date(),
      reviewedById: adminUserId,
      infoRequestedNotes: notes,
      ...(internalNotes !== undefined ? { internalNotes } : {}),
    },
    select: verificationSelect,
  });
}

const DOCUMENT_REVIEW_STATUSES = new Set<string>(["APPROVED", "REJECTED"]);

export async function reviewProviderDocument(
  idOrSlug: string,
  documentId: string,
  adminUserId: string,
  body: unknown
) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");
  const statusValue = String(body.status ?? "").toUpperCase();
  if (!DOCUMENT_REVIEW_STATUSES.has(statusValue)) {
    throw badRequest("status must be APPROVED or REJECTED");
  }
  const status = statusValue as ProviderDocumentStatus;
  const reason = optionalStringField(body, "reason", 1000);
  if (status === ProviderDocumentStatus.REJECTED && !reason) {
    throw badRequest("A rejection reason is required for documents");
  }

  const business = await prisma.providerBusiness.findFirst({
    where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }], deletedAt: null },
    select: { id: true },
  });
  if (!business) throw notFound("Provider business not found");

  const document = await prisma.providerDocument.findFirst({
    where: { id: documentId, providerBusinessId: business.id },
    select: { id: true },
  });
  if (!document) throw notFound("Document not found");

  return prisma.providerDocument.update({
    where: { id: document.id },
    data: {
      status,
      reviewedById: adminUserId,
      reviewedAt: new Date(),
      rejectionReason: status === ProviderDocumentStatus.REJECTED ? reason : null,
    },
    select: {
      id: true,
      type: true,
      title: true,
      status: true,
      rejectionReason: true,
      reviewedAt: true,
    },
  });
}

export async function getProviderDocumentFile(idOrSlug: string, documentId: string) {
  const business = await prisma.providerBusiness.findFirst({
    where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }], deletedAt: null },
    select: { id: true },
  });
  if (!business) throw notFound("Provider business not found");

  const document = await prisma.providerDocument.findFirst({
    where: { id: documentId, providerBusinessId: business.id },
    select: { id: true, type: true, title: true, fileUrl: true, storageKey: true, mimeType: true, fileSize: true, status: true },
  });
  if (!document) throw notFound("Document not found");
  // fileUrl is only exposed on this permission-gated endpoint so reviewers can open the file.
  return document;
}
