import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { deleteAddress, getAddress, updateAddress } from "@/lib/customer/addresses";

type Ctx = RouteContext<"/api/customer/addresses/[id]">;

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    const { id } = await ctx.params;
    return NextResponse.json(await getAddress(user.id, id));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    const { id } = await ctx.params;
    const body = await request.json().catch(() => null);
    return NextResponse.json(await updateAddress(user.id, id, body));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(_request: NextRequest, ctx: Ctx) {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    const { id } = await ctx.params;
    return NextResponse.json(await deleteAddress(user.id, id));
  } catch (error) {
    return handleAuthError(error);
  }
}
