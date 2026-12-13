import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { listOrders } from "@/lib/admin/orders";

export async function GET(request: NextRequest) {
  try {
    await requirePermission("orders.view");
    return NextResponse.json(await listOrders(request.nextUrl.searchParams));
  } catch (error) {
    return handleAuthError(error);
  }
}
