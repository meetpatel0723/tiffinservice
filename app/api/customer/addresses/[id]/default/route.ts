import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { setDefaultAddress } from "@/lib/customer/addresses";

type Ctx = RouteContext<"/api/customer/addresses/[id]/default">;

export async function POST(_request: NextRequest, ctx: Ctx) {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    const { id } = await ctx.params;
    return NextResponse.json(await setDefaultAddress(user.id, id));
  } catch (error) {
    return handleAuthError(error);
  }
}
