import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireProviderBusinessAccess, requireRole } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { removeUnavailableDate } from "@/lib/provider/business";

type Ctx = RouteContext<"/api/provider/businesses/[id]/unavailable-dates/[dateId]">;

export async function DELETE(_request: NextRequest, ctx: Ctx) {
  try {
    const { id, dateId } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    await requireProviderBusinessAccess(id);
    const profileId = user.providerProfile?.id;
    if (!profileId) return NextResponse.json({ error: "Provider profile not found" }, { status: 403 });
    return NextResponse.json(await removeUnavailableDate(profileId, id, dateId));
  } catch (error) {
    return handleAuthError(error);
  }
}
