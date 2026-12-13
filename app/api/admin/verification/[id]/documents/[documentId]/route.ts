import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { reviewProviderDocument } from "@/lib/admin/verification";
import { recordAdminAction } from "@/lib/admin/shared";
import { getClientIp } from "@/lib/auth/rate-limit";

type Ctx = RouteContext<"/api/admin/verification/[id]/documents/[documentId]">;

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission("providers.review");
    const { id, documentId } = await ctx.params;
    const body = await request.json().catch(() => null);
    const result = await reviewProviderDocument(id, documentId, user.id, body);
    await recordAdminAction({
      adminUserId: user.id,
      action: "provider.document.review",
      entityType: "ProviderDocument",
      entityId: documentId,
      metadata: { status: result.status },
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleAuthError(error);
  }
}
