import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireProviderBusinessAccess, requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { getProviderBusiness, updateProviderBusiness } from "@/lib/provider/business";

type Ctx = RouteContext<"/api/provider/businesses/[id]">;

async function resolve(user: { id: string; providerProfile?: { id: string } | null }, id: string) {
  await requireProviderBusinessAccess(id);
  const profileId = user.providerProfile?.id;
  if (!profileId) return null;
  return profileId;
}

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = await resolve(user, id);
    if (!profileId) return jsonError(403, "Provider profile not found");
    return NextResponse.json(await getProviderBusiness(profileId, id));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = await resolve(user, id);
    if (!profileId) return jsonError(403, "Provider profile not found");
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    return NextResponse.json(await updateProviderBusiness(profileId, id, body));
  } catch (error) {
    return handleAuthError(error);
  }
}
