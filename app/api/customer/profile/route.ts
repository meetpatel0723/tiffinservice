import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { getCustomerProfile, updateCustomerProfile } from "@/lib/customer/profile";

export async function GET() {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    return NextResponse.json(await getCustomerProfile(user.id));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    const body = await request.json().catch(() => null);
    return NextResponse.json(await updateCustomerProfile(user.id, body));
  } catch (error) {
    return handleAuthError(error);
  }
}
