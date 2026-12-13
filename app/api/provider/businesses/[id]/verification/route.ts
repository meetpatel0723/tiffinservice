import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireProviderBusinessAccess, requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { getVerification, submitVerification } from "@/lib/provider/verification";

type Ctx = RouteContext<"/api/provider/businesses/[id]/verification">;

async function resolve(user: { providerProfile?: { id: string } | null }, id: string) {
  await requireProviderBusinessAccess(id);
  return user.providerProfile?.id ?? null;
}

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = await resolve(user, id);
    if (!profileId) return jsonError(403, "Provider profile not found");
    return NextResponse.json(await getVerification(profileId, id));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(_request: NextRequest, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = await resolve(user, id);
    if (!profileId) return jsonError(403, "Provider profile not found");
    const verification = await submitVerification(profileId, id);
    return NextResponse.json(verification);
  } catch (error) {
    return handleAuthError(error);
  }
}
