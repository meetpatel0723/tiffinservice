import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireProviderBusinessAccess, requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { addUnavailableDate, listUnavailableDates } from "@/lib/provider/business";

type Ctx = RouteContext<"/api/provider/businesses/[id]/unavailable-dates">;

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
    return NextResponse.json({ data: await listUnavailableDates(profileId, id) });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = await resolve(user, id);
    if (!profileId) return jsonError(403, "Provider profile not found");
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const entry = await addUnavailableDate(profileId, id, body);
    return NextResponse.json(entry, { status: 201 });
  } catch (error) {
    return handleAuthError(error);
  }
}
