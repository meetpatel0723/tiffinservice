import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { getCustomerAccount, updateCustomerAccount } from "@/lib/customer/profile";

export async function GET() {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    return NextResponse.json(await getCustomerAccount(user.id));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    const body = await request.json().catch(() => null);
    const account = await updateCustomerAccount(user.id, body);
    return NextResponse.json(account);
  } catch (error) {
    return handleAuthError(error);
  }
}
