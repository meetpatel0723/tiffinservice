import { prisma } from "@/lib/prisma";
import { badRequest, notFound } from "@/lib/auth/errors";
import { ComplaintCategory, ComplaintPriority, ComplaintStatus, UserRoleType } from "@/generated/prisma/client";
import { enumParam, parsePageParams, paginated, requireBody, searchString } from "@/lib/admin/shared";
import { optionalStringField } from "@/lib/admin/shared";
import { isRecord, str } from "@/lib/auth/validation";

const COMPLAINT_STATUSES = new Set(Object.values(ComplaintStatus) as string[]);
const COMPLAINT_PRIORITIES = new Set(Object.values(ComplaintPriority) as string[]);
const COMPLAINT_CATEGORIES = new Set(Object.values(ComplaintCategory) as string[]);

const complaintSelect = {
  id: true,
  complaintNumber: true,
  category: true,
  priority: true,
  status: true,
  subject: true,
  description: true,
  resolution: true,
  createdAt: true,
  updatedAt: true,
  reporter: { select: { id: true, name: true, email: true, phone: true } },
  assignedTo: { select: { id: true, name: true, email: true } },
  providerBusiness: { select: { id: true, slug: true, businessName: true } },
  order: { select: { id: true, orderNumber: true, status: true, total: true } },
  subscription: { select: { id: true, planName: true, status: true } },
  _count: { select: { notes: true } },
} as const;

export async function listComplaints(searchParams: URLSearchParams) {
  const params = parsePageParams(searchParams);
  const q = searchString(searchParams);
  const status = enumParam(searchParams, "status", COMPLAINT_STATUSES) as ComplaintStatus | undefined;
  const priority = enumParam(searchParams, "priority", COMPLAINT_PRIORITIES) as ComplaintPriority | undefined;
  const category = enumParam(searchParams, "category", COMPLAINT_CATEGORIES) as ComplaintCategory | undefined;
  const assignedToId = searchParams.get("assignedToId");
  const unassigned = searchParams.get("unassigned") === "true";

  const where: Record<string, unknown> = {};
  if (status) where.status = status;
  if (priority) where.priority = priority;
  if (category) where.category = category;
  if (assignedToId) where.assignedToId = assignedToId;
  if (unassigned) where.assignedToId = null;
  if (q) {
    where.OR = [
      { complaintNumber: { contains: q, mode: "insensitive" } },
      { subject: { contains: q, mode: "insensitive" } },
      { description: { contains: q, mode: "insensitive" } },
      { reporter: { name: { contains: q, mode: "insensitive" } } },
    ];
  }

  const [total, items] = await Promise.all([
    prisma.complaint.count({ where }),
    prisma.complaint.findMany({
      where,
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      skip: params.skip,
      take: params.take,
      select: complaintSelect,
    }),
  ]);
  return paginated(items, total, params);
}

export async function getComplaint(id: string) {
  const complaint = await prisma.complaint.findUnique({
    where: { id },
    select: {
      ...complaintSelect,
      notes: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          body: true,
          isInternal: true,
          createdAt: true,
          author: { select: { id: true, name: true } },
        },
      },
    },
  });
  if (!complaint) throw notFound("Complaint not found");
  return complaint;
}

async function getComplaintRecord(id: string) {
  const complaint = await prisma.complaint.findUnique({ where: { id }, select: { id: true } });
  if (!complaint) throw notFound("Complaint not found");
  return complaint;
}

export async function updateComplaint(id: string, body: unknown) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");
  await getComplaintRecord(id);

  const data: Record<string, unknown> = {};

  if (body.status !== undefined) {
    const status = String(body.status).toUpperCase();
    if (!COMPLAINT_STATUSES.has(status)) throw badRequest("Invalid complaint status");
    data.status = status as ComplaintStatus;
  }
  if (body.priority !== undefined) {
    const priority = String(body.priority).toUpperCase();
    if (!COMPLAINT_PRIORITIES.has(priority)) throw badRequest("Invalid complaint priority");
    data.priority = priority as ComplaintPriority;
  }
  if (body.category !== undefined) {
    const category = String(body.category).toUpperCase();
    if (!COMPLAINT_CATEGORIES.has(category)) throw badRequest("Invalid complaint category");
    data.category = category as ComplaintCategory;
  }
  if (body.resolution !== undefined) {
    data.resolution = optionalStringField(body, "resolution", 2000);
    if (data.resolution && data.status === undefined) data.status = ComplaintStatus.RESOLVED;
  }
  if (body.assignedToId !== undefined) {
    const assigneeId = str(body.assignedToId);
    if (!assigneeId) {
      data.assignedToId = null;
    } else {
      const assignee = await prisma.user.findFirst({
        where: { id: assigneeId, roles: { some: { role: UserRoleType.ADMIN } }, adminProfile: { status: "ACTIVE" } },
        select: { id: true },
      });
      if (!assignee) throw badRequest("assignedToId must reference an active admin user");
      data.assignedToId = assignee.id;
    }
  }

  if (Object.keys(data).length === 0) throw badRequest("No updatable fields provided");

  return prisma.complaint.update({
    where: { id },
    data,
    select: complaintSelect,
  });
}

export async function addComplaintNote(id: string, adminUserId: string, body: unknown) {
  requireBody(body);
  if (!isRecord(body)) throw badRequest("Invalid request body");
  await getComplaintRecord(id);

  const noteBody = optionalStringField(body, "body", 4000);
  if (!noteBody) throw badRequest("body is required");
  const isInternal = body.isInternal !== false;

  return prisma.complaintNote.create({
    data: { complaintId: id, authorId: adminUserId, body: noteBody, isInternal },
    select: {
      id: true,
      body: true,
      isInternal: true,
      createdAt: true,
      author: { select: { id: true, name: true } },
    },
  });
}
