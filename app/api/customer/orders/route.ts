import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { listCustomerOrders, placeOrder } from "@/lib/customer/orders";

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    return NextResponse.json(
      await listCustomerOrders(user.id, request.nextUrl.searchParams)
    );
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const result = await placeOrder(user.id, body);
    return NextResponse.json(result, { status: result.duplicate ? 200 : 201 });
  } catch (error) {
    return handleAuthError(error);
  }
}
