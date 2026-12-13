import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { getProviderSubscription } from "@/lib/provider/subscriptions";

type Ctx = RouteContext<"/api/provider/subscriptions/[id]">;

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = user.providerProfile?.id;
    if (!profileId) return jsonError(403, "Provider profile not found");
    const { id } = await ctx.params;
    return NextResponse.json({ data: await getProviderSubscription(profileId, id) });
  } catch (error) {
    return handleAuthError(error);
  }
}
