import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { listSettings } from "@/lib/admin/settings";

export async function GET(request: NextRequest) {
  try {
    await requirePermission("settings.manage");
    return NextResponse.json(await listSettings(request.nextUrl.searchParams));
  } catch (error) {
    return handleAuthError(error);
  }
}
