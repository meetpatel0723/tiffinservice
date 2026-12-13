import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { updateAdmin } from "@/lib/admin/admins";
import { adminActor, recordAdminAction } from "@/lib/admin/shared";
import { getClientIp } from "@/lib/auth/rate-limit";
import { isRecord } from "@/lib/auth/validation";

type Ctx = RouteContext<"/api/admin/admins/[id]">;

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission("admin.roles.manage");
    const { id } = await ctx.params;
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const result = await updateAdmin(id, body, adminActor(user));
    await recordAdminAction({
      adminUserId: user.id,
      action: "admin.update",
      entityType: "User",
      entityId: id,
      metadata: {
        role: isRecord(body) ? String(body.roleId ?? body.adminRoleId ?? "") || undefined : undefined,
        status: result?.adminProfile?.status,
      },
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleAuthError(error);
  }
}
