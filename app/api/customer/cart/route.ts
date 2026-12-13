import { NextResponse } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { clearCart, getCart } from "@/lib/customer/cart";

export async function GET() {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    return NextResponse.json({ data: await getCart(user.id) });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE() {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    return NextResponse.json(await clearCart(user.id));
  } catch (error) {
    return handleAuthError(error);
  }
}
