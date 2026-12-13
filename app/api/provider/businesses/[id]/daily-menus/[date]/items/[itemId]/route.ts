import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireProviderBusinessAccess, requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { removeDailyMenuItem } from "@/lib/provider/menus";

type Ctx = RouteContext<"/api/provider/businesses/[id]/daily-menus/[date]/items/[itemId]">;

export async function DELETE(_request: NextRequest, ctx: Ctx) {
  try {
    const { id, date, itemId } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    await requireProviderBusinessAccess(id);
    const profileId = user.providerProfile?.id;
    if (!profileId) return jsonError(403, "Provider profile not found");
    return NextResponse.json(await removeDailyMenuItem(profileId, id, date, itemId));
  } catch (error) {
    return handleAuthError(error);
  }
}
