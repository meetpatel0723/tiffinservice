import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { updateProviderOrderStatus } from "@/lib/provider/orders";

type Ctx = RouteContext<"/api/provider/orders/[id]/status">;

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = user.providerProfile?.id;
    if (!profileId) return jsonError(403, "Provider profile not found");
    const { id } = await ctx.params;
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const result = await updateProviderOrderStatus(profileId, user.id, id, body);
    return NextResponse.json({ data: result });
  } catch (error) {
    return handleAuthError(error);
  }
}
