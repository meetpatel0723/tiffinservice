import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { updateLocation } from "@/lib/admin/locations";
import { recordAdminAction } from "@/lib/admin/shared";
import { getClientIp } from "@/lib/auth/rate-limit";

type Ctx = RouteContext<"/api/admin/locations/[id]">;

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission("providers.manage");
    const { id } = await ctx.params;
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const result = await updateLocation(id, body);
    await recordAdminAction({
      adminUserId: user.id,
      action: "location.update",
      entityType: "Location",
      entityId: id,
      metadata: { status: result.status, name: result.name },
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleAuthError(error);
  }
}
