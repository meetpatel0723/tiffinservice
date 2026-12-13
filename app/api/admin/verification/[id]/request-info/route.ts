import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { requestVerificationInfo } from "@/lib/admin/verification";
import { recordAdminAction } from "@/lib/admin/shared";
import { getClientIp } from "@/lib/auth/rate-limit";

type Ctx = RouteContext<"/api/admin/verification/[id]/request-info">;

export async function POST(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission("providers.review");
    const { id } = await ctx.params;
    const body = await request.json().catch(() => null);
    const result = await requestVerificationInfo(id, user.id, body);
    await recordAdminAction({
      adminUserId: user.id,
      action: "provider.verification.info_requested",
      entityType: "ProviderVerification",
      entityId: result.id,
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleAuthError(error);
  }
}
