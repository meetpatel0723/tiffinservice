import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { listComplaints } from "@/lib/admin/complaints";

export async function GET(request: NextRequest) {
  try {
    await requirePermission("complaints.manage");
    return NextResponse.json(await listComplaints(request.nextUrl.searchParams));
  } catch (error) {
    return handleAuthError(error);
  }
}
