import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { listVerificationRequests } from "@/lib/admin/verification";

export async function GET(request: NextRequest) {
  try {
    await requirePermission("providers.review");
    return NextResponse.json(await listVerificationRequests(request.nextUrl.searchParams));
  } catch (error) {
    return handleAuthError(error);
  }
}
