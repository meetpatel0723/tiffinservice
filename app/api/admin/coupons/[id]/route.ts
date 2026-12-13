import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { getCoupon, updateCoupon } from "@/lib/admin/coupons";
import { recordAdminAction } from "@/lib/admin/shared";
import { getClientIp } from "@/lib/auth/rate-limit";

type Ctx = RouteContext<"/api/admin/coupons/[id]">;

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    await requirePermission("coupons.manage");
    const { id } = await ctx.params;
    return NextResponse.json(await getCoupon(id));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission("coupons.manage");
    const { id } = await ctx.params;
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const result = await updateCoupon(id, body);
    await recordAdminAction({
      adminUserId: user.id,
      action: "coupon.update",
      entityType: "Coupon",
      entityId: id,
      metadata: { code: result.code, status: result.status },
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleAuthError(error);
  }
}
