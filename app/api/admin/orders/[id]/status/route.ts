import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { updateOrderStatus } from "@/lib/admin/orders";
import { recordAdminAction } from "@/lib/admin/shared";
import { getClientIp } from "@/lib/auth/rate-limit";

type Ctx = RouteContext<"/api/admin/orders/[id]/status">;

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission("orders.manage");
    const { id } = await ctx.params;
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const result = await updateOrderStatus(id, user.id, body);
    await recordAdminAction({
      adminUserId: user.id,
      action: "order.status_update",
      entityType: "Order",
      entityId: id,
      metadata: { status: result.status },
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleAuthError(error);
  }
}
