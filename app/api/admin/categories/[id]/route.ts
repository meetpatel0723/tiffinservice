import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { deleteCategory, updateCategory } from "@/lib/admin/categories";
import { recordAdminAction } from "@/lib/admin/shared";
import { getClientIp } from "@/lib/auth/rate-limit";

type Ctx = RouteContext<"/api/admin/categories/[id]">;

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission("food.manage");
    const { id } = await ctx.params;
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const result = await updateCategory(id, body);
    await recordAdminAction({
      adminUserId: user.id,
      action: "category.update",
      entityType: "FoodCategory",
      entityId: id,
      metadata: { isActive: result.isActive, sortOrder: result.sortOrder },
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(_request: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission("food.manage");
    const { id } = await ctx.params;
    const result = await deleteCategory(id);
    await recordAdminAction({
      adminUserId: user.id,
      action: "category.delete",
      entityType: "FoodCategory",
      entityId: id,
      metadata: { deactivated: "deactivated" in result ? result.deactivated : false },
      ipAddress: getClientIp(_request),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleAuthError(error);
  }
}
