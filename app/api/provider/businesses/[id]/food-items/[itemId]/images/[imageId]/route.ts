import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireProviderBusinessAccess, requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { deleteFoodImage, updateFoodImage } from "@/lib/provider/food";

type Ctx = RouteContext<"/api/provider/businesses/[id]/food-items/[itemId]/images/[imageId]">;

async function resolve(user: { providerProfile?: { id: string } | null }, id: string) {
  await requireProviderBusinessAccess(id);
  return user.providerProfile?.id ?? null;
}

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const { id, itemId, imageId } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = await resolve(user, id);
    if (!profileId) return jsonError(403, "Provider profile not found");
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    return NextResponse.json(await updateFoodImage(profileId, id, itemId, imageId, body));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(_request: NextRequest, ctx: Ctx) {
  try {
    const { id, itemId, imageId } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = await resolve(user, id);
    if (!profileId) return jsonError(403, "Provider profile not found");
    return NextResponse.json(await deleteFoodImage(profileId, id, itemId, imageId));
  } catch (error) {
    return handleAuthError(error);
  }
}
