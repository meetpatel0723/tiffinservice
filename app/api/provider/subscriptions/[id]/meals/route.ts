import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { getProviderSubscriptionMeals } from "@/lib/provider/subscriptions";

type Ctx = RouteContext<"/api/provider/subscriptions/[id]/meals">;

export async function GET(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = user.providerProfile?.id;
    if (!profileId) return jsonError(403, "Provider profile not found");
    const { id } = await ctx.params;
    return NextResponse.json({
      data: await getProviderSubscriptionMeals(profileId, id, request.nextUrl.searchParams),
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
