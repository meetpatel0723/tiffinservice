import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { getOrder } from "@/lib/admin/orders";

type Ctx = RouteContext<"/api/admin/orders/[id]">;

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    await requirePermission("orders.view");
    const { id } = await ctx.params;
    return NextResponse.json(await getOrder(id));
  } catch (error) {
    return handleAuthError(error);
  }
}
