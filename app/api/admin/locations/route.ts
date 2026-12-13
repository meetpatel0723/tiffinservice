import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { createLocation, listLocations } from "@/lib/admin/locations";
import { recordAdminAction } from "@/lib/admin/shared";
import { getClientIp } from "@/lib/auth/rate-limit";

export async function GET(request: NextRequest) {
  try {
    await requirePermission("providers.manage");
    return NextResponse.json(await listLocations(request.nextUrl.searchParams));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requirePermission("providers.manage");
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const result = await createLocation(body);
    await recordAdminAction({
      adminUserId: user.id,
      action: "location.create",
      entityType: "Location",
      entityId: result.id,
      metadata: { type: result.type, name: result.name },
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleAuthError(error);
  }
}
