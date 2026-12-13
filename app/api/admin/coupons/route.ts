import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { createCoupon, listCoupons } from "@/lib/admin/coupons";
import { recordAdminAction } from "@/lib/admin/shared";
import { getClientIp } from "@/lib/auth/rate-limit";

export async function GET(request: NextRequest) {
  try {
    await requirePermission("coupons.manage");
    return NextResponse.json(await listCoupons(request.nextUrl.searchParams));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requirePermission("coupons.manage");
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const result = await createCoupon(body, user.id);
    await recordAdminAction({
      adminUserId: user.id,
      action: "coupon.create",
      entityType: "Coupon",
      entityId: result.id,
      metadata: { code: result.code },
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleAuthError(error);
  }
}
