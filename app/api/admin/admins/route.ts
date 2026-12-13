import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { createAdmin, listAdmins } from "@/lib/admin/admins";
import { adminActor, recordAdminAction } from "@/lib/admin/shared";
import { getClientIp } from "@/lib/auth/rate-limit";

export async function GET(request: NextRequest) {
  try {
    await requirePermission("admin.roles.manage");
    return NextResponse.json(await listAdmins(request.nextUrl.searchParams));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requirePermission("admin.roles.manage");
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const result = await createAdmin(body, adminActor(user));
    const { temporaryPassword, ...admin } = result as typeof result & { temporaryPassword?: string | null };
    await recordAdminAction({
      adminUserId: user.id,
      action: "admin.create",
      entityType: "User",
      entityId: admin.id,
      metadata: { role: admin.adminProfile?.role.name },
      ipAddress: getClientIp(request),
    });
    return NextResponse.json({ ...admin, temporaryPassword }, { status: 201 });
  } catch (error) {
    return handleAuthError(error);
  }
}
