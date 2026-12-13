import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireProviderBusinessAccess, requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { deleteDailyMenu, getDailyMenu, setDailyMenuPublished, updateDailyMenu } from "@/lib/provider/menus";
import { isRecord } from "@/lib/auth/validation";

type Ctx = RouteContext<"/api/provider/businesses/[id]/daily-menus/[date]">;

async function resolve(user: { providerProfile?: { id: string } | null }, id: string) {
  await requireProviderBusinessAccess(id);
  return user.providerProfile?.id ?? null;
}

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    const { id, date } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = await resolve(user, id);
    if (!profileId) return jsonError(403, "Provider profile not found");
    return NextResponse.json(await getDailyMenu(profileId, id, date));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const { id, date } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = await resolve(user, id);
    if (!profileId) return jsonError(403, "Provider profile not found");
    const body = await request.json().catch(() => null);
    if (!isRecord(body)) return jsonError(400, "Invalid request body");
    if (typeof body.isPublished === "boolean") {
      return NextResponse.json(await setDailyMenuPublished(profileId, id, date, body.isPublished));
    }
    return NextResponse.json(await updateDailyMenu(profileId, id, date, body));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(_request: NextRequest, ctx: Ctx) {
  try {
    const { id, date } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = await resolve(user, id);
    if (!profileId) return jsonError(403, "Provider profile not found");
    return NextResponse.json(await deleteDailyMenu(profileId, id, date));
  } catch (error) {
    return handleAuthError(error);
  }
}
