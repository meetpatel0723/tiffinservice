import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { cancelCustomerSubscription } from "@/lib/customer/subscriptions";

type Ctx = RouteContext<"/api/customer/subscriptions/[id]/cancel">;

export async function POST(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    const { id } = await ctx.params;
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    return NextResponse.json(await cancelCustomerSubscription(user.id, id, body));
  } catch (error) {
    return handleAuthError(error);
  }
}
