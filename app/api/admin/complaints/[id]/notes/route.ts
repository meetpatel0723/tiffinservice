import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { addComplaintNote } from "@/lib/admin/complaints";
import { recordAdminAction } from "@/lib/admin/shared";
import { getClientIp } from "@/lib/auth/rate-limit";

type Ctx = RouteContext<"/api/admin/complaints/[id]/notes">;

export async function POST(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission("complaints.manage");
    const { id } = await ctx.params;
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const result = await addComplaintNote(id, user.id, body);
    await recordAdminAction({
      adminUserId: user.id,
      action: "complaint.note",
      entityType: "Complaint",
      entityId: id,
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleAuthError(error);
  }
}
