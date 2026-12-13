import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { getCustomerOrder } from "@/lib/customer/orders";

type Ctx = RouteContext<"/api/customer/orders/[id]">;

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    const { id } = await ctx.params;
    return NextResponse.json({ data: await getCustomerOrder(user.id, id) });
  } catch (error) {
    return handleAuthError(error);
  }
}
