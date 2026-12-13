import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { getComplaint, updateComplaint } from "@/lib/admin/complaints";
import { recordAdminAction } from "@/lib/admin/shared";
import { getClientIp } from "@/lib/auth/rate-limit";

type Ctx = RouteContext<"/api/admin/complaints/[id]">;

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    await requirePermission("complaints.manage");
    const { id } = await ctx.params;
    return NextResponse.json(await getComplaint(id));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission("complaints.manage");
    const { id } = await ctx.params;
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const result = await updateComplaint(id, body);
    await recordAdminAction({
      adminUserId: user.id,
      action: "complaint.update",
      entityType: "Complaint",
      entityId: id,
      metadata: { status: result.status, resolution: result.resolution ? "set" : undefined },
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleAuthError(error);
  }
}
