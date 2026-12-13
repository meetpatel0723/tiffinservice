import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { listProviders } from "@/lib/admin/providers";

export async function GET(request: NextRequest) {
  try {
    await requirePermission("providers.view");
    return NextResponse.json(await listProviders(request.nextUrl.searchParams));
  } catch (error) {
    return handleAuthError(error);
  }
}
