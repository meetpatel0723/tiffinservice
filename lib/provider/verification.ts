import { prisma } from "@/lib/prisma";
import { badRequest, conflict, forbidden, notFound } from "@/lib/auth/errors";
import { getOwnedBusiness } from "@/lib/provider/business";
import { parseDocumentInput, parseDocumentUpdateInput } from "@/lib/provider/validation";
import { DocumentType, ProviderDocumentStatus, ProviderVerificationStatus } from "@/generated/prisma/client";

const verificationSelect = {
  id: true,
  status: true,
  submittedAt: true,
  reviewedAt: true,
  rejectionReason: true,
  infoRequestedNotes: true,
  createdAt: true,
  updatedAt: true,
} as const;

const documentSelect = {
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
  createdAt: true,
  updatedAt: true,
} as const;

async function getBusinessWithVerification(providerProfileId: string, idOrSlug: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  const full = await prisma.providerBusiness.findUniqueOrThrow({
    where: { id: business.id },
    select: {
      id: true,
      businessName: true,
      verification: { select: verificationSelect },
    },
  });
  return full;
}

export async function getVerification(providerProfileId: string, idOrSlug: string) {
  const business = await getBusinessWithVerification(providerProfileId, idOrSlug);
  const documents = await prisma.providerDocument.findMany({
    where: { providerBusinessId: business.id },
    orderBy: [{ type: "asc" }, { createdAt: "asc" }],
    select: documentSelect,
  });
  return {
    businessId: business.id,
    businessName: business.businessName,
    // Admin-only fields (internalNotes, reviewedById) are never selected or exposed.
    verification: business.verification ?? {
      id: null,
      status: ProviderVerificationStatus.UNSUBMITTED,
      submittedAt: null,
      reviewedAt: null,
      rejectionReason: null,
      infoRequestedNotes: null,
      createdAt: null,
      updatedAt: null,
    },
    documents,
  };
}

export async function submitVerification(providerProfileId: string, idOrSlug: string) {
  const business = await getBusinessWithVerification(providerProfileId, idOrSlug);
  if (business.verification?.status === ProviderVerificationStatus.PENDING) {
    throw conflict("Verification is already pending review");
  }
  if (business.verification?.status === ProviderVerificationStatus.VERIFIED) {
    throw badRequest("Business is already verified");
  }

  return prisma.$transaction(async (tx) => {
    const verification = business.verification
      ? await tx.providerVerification.update({
          where: { id: business.verification.id },
          data: {
            status: ProviderVerificationStatus.PENDING,
            submittedAt: new Date(),
            rejectionReason: null,
            infoRequestedNotes: null,
          },
          select: verificationSelect,
        })
      : await tx.providerVerification.create({
          data: {
            providerBusinessId: business.id,
            status: ProviderVerificationStatus.PENDING,
            submittedAt: new Date(),
          },
          select: verificationSelect,
        });

    await tx.providerDocument.updateMany({
      where: {
        providerBusinessId: business.id,
        status: { in: [ProviderDocumentStatus.UPLOADED, ProviderDocumentStatus.REJECTED] },
      },
      data: { status: ProviderDocumentStatus.UNDER_REVIEW, rejectionReason: null },
    });

    return verification;
  });
}

export async function listDocuments(providerProfileId: string, idOrSlug: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  return prisma.providerDocument.findMany({
    where: { providerBusinessId: business.id },
    orderBy: [{ type: "asc" }, { createdAt: "asc" }],
    select: documentSelect,
  });
}

async function assertDocumentsEditable(providerBusinessId: string) {
  const verification = await prisma.providerVerification.findUnique({
    where: { providerBusinessId },
    select: { status: true },
  });
  if (verification?.status === ProviderVerificationStatus.VERIFIED) {
    throw forbidden("Documents cannot be modified after verification is approved");
  }
}

export async function createDocument(providerProfileId: string, idOrSlug: string, body: unknown) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  await assertDocumentsEditable(business.id);
  const input = parseDocumentInput(body);
  return prisma.providerDocument.create({
    data: {
      providerBusinessId: business.id,
      type: input.type as DocumentType,
      title: input.title,
      fileUrl: input.fileUrl,
      storageKey: input.storageKey,
      mimeType: input.mimeType,
      fileSize: input.fileSize,
    },
    select: documentSelect,
  });
}

export async function updateDocument(
  providerProfileId: string,
  idOrSlug: string,
  documentId: string,
  body: unknown
) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  await assertDocumentsEditable(business.id);
  const existing = await prisma.providerDocument.findFirst({
    where: { id: documentId, providerBusinessId: business.id },
    select: { id: true, status: true },
  });
  if (!existing) throw notFound("Document not found");
  if (existing.status === ProviderDocumentStatus.APPROVED || existing.status === ProviderDocumentStatus.UNDER_REVIEW) {
    throw forbidden("Document cannot be edited while under review or after approval");
  }
  const input = parseDocumentUpdateInput(body);
  // Providers can never change review outcomes or reviewer fields.
  return prisma.providerDocument.update({
    where: { id: existing.id },
    data: input,
    select: documentSelect,
  });
}

export async function deleteDocument(providerProfileId: string, idOrSlug: string, documentId: string) {
  const business = await getOwnedBusiness(providerProfileId, idOrSlug);
  await assertDocumentsEditable(business.id);
  const existing = await prisma.providerDocument.findFirst({
    where: { id: documentId, providerBusinessId: business.id },
    select: { id: true, status: true },
  });
  if (!existing) throw notFound("Document not found");
  if (existing.status === ProviderDocumentStatus.APPROVED || existing.status === ProviderDocumentStatus.UNDER_REVIEW) {
    throw forbidden("Document cannot be deleted while under review or after approval");
  }
  await prisma.providerDocument.delete({ where: { id: existing.id } });
  return { ok: true };
}
