import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { listCustomerSubscriptionMeals } from "@/lib/customer/subscriptions";

type Ctx = RouteContext<"/api/customer/subscriptions/[id]/meals">;

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    const { id } = await ctx.params;
    return NextResponse.json({
      data: await listCustomerSubscriptionMeals(user.id, id),
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
