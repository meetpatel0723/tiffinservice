import { NextResponse, type NextRequest } from "next/server";
import { handleAuthError } from "@/lib/auth/http";
import { listPublicSubscriptionPlans } from "@/lib/subscriptions/plans";

type Ctx = RouteContext<"/api/providers/[id]/subscription-plans">;

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    return NextResponse.json(await listPublicSubscriptionPlans(id));
  } catch (error) {
    return handleAuthError(error);
  }
}
