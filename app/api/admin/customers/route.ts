import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { listCustomers } from "@/lib/admin/customers";

export async function GET(request: NextRequest) {
  try {
    await requirePermission("users.view");
    return NextResponse.json(await listCustomers(request.nextUrl.searchParams));
  } catch (error) {
    return handleAuthError(error);
  }
}
