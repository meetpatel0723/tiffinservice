import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { getProvider, updateProvider } from "@/lib/admin/providers";
import { recordAdminAction } from "@/lib/admin/shared";
import { getClientIp } from "@/lib/auth/rate-limit";

type Ctx = RouteContext<"/api/admin/providers/[id]">;

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    await requirePermission("providers.view");
    const { id } = await ctx.params;
    return NextResponse.json(await getProvider(id));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission("providers.manage");
    const { id } = await ctx.params;
    const body = await request.json().catch(() => null);
    const result = await updateProvider(id, body);
    await recordAdminAction({
      adminUserId: user.id,
      action: "provider.update",
      entityType: "ProviderBusiness",
      entityId: result.id,
      metadata: { status: result.status, isPublished: result.isPublished },
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleAuthError(error);
  }
}
