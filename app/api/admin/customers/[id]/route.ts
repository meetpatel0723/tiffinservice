import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { getCustomer, updateCustomer } from "@/lib/admin/customers";
import { recordAdminAction } from "@/lib/admin/shared";
import { getClientIp } from "@/lib/auth/rate-limit";

type Ctx = RouteContext<"/api/admin/customers/[id]">;

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    await requirePermission("users.view");
    const { id } = await ctx.params;
    return NextResponse.json(await getCustomer(id));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission("users.manage");
    const { id } = await ctx.params;
    const body = await request.json().catch(() => null);
    const result = await updateCustomer(id, body);
    await recordAdminAction({
      adminUserId: user.id,
      action: "customer.update",
      entityType: "Customer",
      entityId: id,
      metadata: { status: result.status },
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleAuthError(error);
  }
}
