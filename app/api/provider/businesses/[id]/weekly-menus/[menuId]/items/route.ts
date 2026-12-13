import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireProviderBusinessAccess, requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { addWeeklyMenuItem } from "@/lib/provider/menus";

type Ctx = RouteContext<"/api/provider/businesses/[id]/weekly-menus/[menuId]/items">;

export async function POST(request: NextRequest, ctx: Ctx) {
  try {
    const { id, menuId } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    await requireProviderBusinessAccess(id);
    const profileId = user.providerProfile?.id;
    if (!profileId) return jsonError(403, "Provider profile not found");
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const item = await addWeeklyMenuItem(profileId, id, menuId, body);
    return NextResponse.json(item, { status: 201 });
  } catch (error) {
    return handleAuthError(error);
  }
}
