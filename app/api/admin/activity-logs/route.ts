import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { parsePageParams, paginated } from "@/lib/admin/shared";

export async function GET(request: NextRequest) {
  try {
    await requirePermission("audit.view");
    const params = parsePageParams(request.nextUrl.searchParams);
    const entityType = request.nextUrl.searchParams.get("entityType");
    const adminUserId = request.nextUrl.searchParams.get("adminUserId");
    const action = request.nextUrl.searchParams.get("action");

    const where: Record<string, unknown> = {};
    if (entityType) where.entityType = entityType;
    if (adminUserId) where.adminUserId = adminUserId;
    if (action) where.action = { contains: action, mode: "insensitive" };

    const [total, items] = await Promise.all([
      prisma.adminActivityLog.count({ where }),
      prisma.adminActivityLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: params.skip,
        take: params.take,
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          metadata: true,
          ipAddress: true,
          createdAt: true,
          adminUser: { select: { id: true, name: true, email: true } },
        },
      }),
    ]);
    return NextResponse.json(paginated(items, total, params));
  } catch (error) {
    return handleAuthError(error);
  }
}
