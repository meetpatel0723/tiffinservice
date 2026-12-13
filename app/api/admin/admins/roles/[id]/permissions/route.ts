import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { updateRolePermissions } from "@/lib/admin/admins";
import { adminActor, recordAdminAction } from "@/lib/admin/shared";
import { getClientIp } from "@/lib/auth/rate-limit";

type Ctx = RouteContext<"/api/admin/admins/roles/[id]/permissions">;

export async function PUT(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission("admin.permissions.manage");
    const { id } = await ctx.params;
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const result = await updateRolePermissions(id, body, adminActor(user));
    await recordAdminAction({
      adminUserId: user.id,
      action: "admin.role_permissions.update",
      entityType: "AdminRole",
      entityId: id,
      metadata: { role: result?.name, permissionCount: result?.rolePermissions.length },
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleAuthError(error);
  }
}
