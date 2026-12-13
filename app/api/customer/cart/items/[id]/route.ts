import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { removeCartItem, updateCartItem } from "@/lib/customer/cart";

type Ctx = RouteContext<"/api/customer/cart/items/[id]">;

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    const { id } = await ctx.params;
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    return NextResponse.json({ data: await updateCartItem(user.id, id, body) });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(_request: NextRequest, ctx: Ctx) {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    const { id } = await ctx.params;
    return NextResponse.json({ data: await removeCartItem(user.id, id) });
  } catch (error) {
    return handleAuthError(error);
  }
}
