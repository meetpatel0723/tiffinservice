import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { rejectProvider } from "@/lib/admin/verification";
import { recordAdminAction } from "@/lib/admin/shared";
import { getClientIp } from "@/lib/auth/rate-limit";

type Ctx = RouteContext<"/api/admin/verification/[id]/reject">;

export async function POST(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission("providers.review");
    const { id } = await ctx.params;
    const body = await request.json().catch(() => null);
    const result = await rejectProvider(id, user.id, body);
    await recordAdminAction({
      adminUserId: user.id,
      action: "provider.reject",
      entityType: "ProviderBusiness",
      entityId: result.id,
      metadata: { reason: typeof (body as Record<string, unknown> | null)?.reason === "string" ? String((body as Record<string, unknown>).reason).slice(0, 200) : undefined },
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleAuthError(error);
  }
}
