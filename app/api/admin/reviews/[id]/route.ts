import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { getReview, moderateReview } from "@/lib/admin/reviews";
import { recordAdminAction } from "@/lib/admin/shared";
import { getClientIp } from "@/lib/auth/rate-limit";
import { isRecord, str } from "@/lib/auth/validation";

type Ctx = RouteContext<"/api/admin/reviews/[id]">;

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    await requirePermission("reviews.moderate");
    const { id } = await ctx.params;
    return NextResponse.json(await getReview(id));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission("reviews.moderate");
    const { id } = await ctx.params;
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const result = await moderateReview(id, body);
    const reason = isRecord(body) ? str(body.reason) : "";
    await recordAdminAction({
      adminUserId: user.id,
      action: "review.moderate",
      entityType: "Review",
      entityId: id,
      metadata: { status: result.status, reason: reason || undefined },
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleAuthError(error);
  }
}
