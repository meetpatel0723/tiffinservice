import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireProviderBusinessAccess, requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import {
  deleteSubscriptionPlan,
  getSubscriptionPlan,
  setSubscriptionPlanActive,
  updateSubscriptionPlan,
} from "@/lib/provider/plans";
import { isRecord } from "@/lib/auth/validation";

type Ctx = RouteContext<"/api/provider/businesses/[id]/subscription-plans/[planId]">;

async function resolve(user: { providerProfile?: { id: string } | null }, id: string) {
  await requireProviderBusinessAccess(id);
  return user.providerProfile?.id ?? null;
}

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    const { id, planId } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = await resolve(user, id);
    if (!profileId) return jsonError(403, "Provider profile not found");
    return NextResponse.json(await getSubscriptionPlan(profileId, id, planId));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const { id, planId } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = await resolve(user, id);
    if (!profileId) return jsonError(403, "Provider profile not found");
    const body = await request.json().catch(() => null);
    if (!isRecord(body)) return jsonError(400, "Invalid request body");
    // Dedicated activate/deactivate shortcut.
    if (typeof body.active === "boolean" && Object.keys(body).length === 1) {
      return NextResponse.json(await setSubscriptionPlanActive(profileId, id, planId, body.active));
    }
    return NextResponse.json(await updateSubscriptionPlan(profileId, id, planId, body));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(_request: NextRequest, ctx: Ctx) {
  try {
    const { id, planId } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = await resolve(user, id);
    if (!profileId) return jsonError(403, "Provider profile not found");
    return NextResponse.json(await deleteSubscriptionPlan(profileId, id, planId));
  } catch (error) {
    return handleAuthError(error);
  }
}
