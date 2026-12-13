import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { getReportsSummary } from "@/lib/admin/reports";

export async function GET(request: NextRequest) {
  try {
    await requirePermission("reports.view");
    return NextResponse.json(await getReportsSummary(request.nextUrl.searchParams));
  } catch (error) {
    return handleAuthError(error);
  }
}
