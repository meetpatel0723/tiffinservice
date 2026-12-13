import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { createAddress, listAddresses } from "@/lib/customer/addresses";

export async function GET() {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    return NextResponse.json({ data: await listAddresses(user.id) });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const address = await createAddress(user.id, body);
    return NextResponse.json(address, { status: 201 });
  } catch (error) {
    return handleAuthError(error);
  }
}
