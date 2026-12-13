import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { listSubscriptions } from "@/lib/admin/subscriptions";

export async function GET(request: NextRequest) {
  try {
    await requirePermission("subscriptions.view");
    return NextResponse.json(await listSubscriptions(request.nextUrl.searchParams));
  } catch (error) {
    return handleAuthError(error);
  }
}
