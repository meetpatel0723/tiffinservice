import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireProviderBusinessAccess, requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { deleteWeeklyMenu, getWeeklyMenu, updateWeeklyMenu } from "@/lib/provider/menus";

type Ctx = RouteContext<"/api/provider/businesses/[id]/weekly-menus/[menuId]">;

async function resolve(user: { providerProfile?: { id: string } | null }, id: string) {
  await requireProviderBusinessAccess(id);
  return user.providerProfile?.id ?? null;
}

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    const { id, menuId } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = await resolve(user, id);
    if (!profileId) return jsonError(403, "Provider profile not found");
    return NextResponse.json(await getWeeklyMenu(profileId, id, menuId));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const { id, menuId } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = await resolve(user, id);
    if (!profileId) return jsonError(403, "Provider profile not found");
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    return NextResponse.json(await updateWeeklyMenu(profileId, id, menuId, body));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(_request: NextRequest, ctx: Ctx) {
  try {
    const { id, menuId } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = await resolve(user, id);
    if (!profileId) return jsonError(403, "Provider profile not found");
    return NextResponse.json(await deleteWeeklyMenu(profileId, id, menuId));
  } catch (error) {
    return handleAuthError(error);
  }
}
