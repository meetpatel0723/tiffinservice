import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { getProviderProfile, updateProviderProfile } from "@/lib/provider/profile";

export async function GET() {
  try {
    const user = await requireRole(UserRoleType.PROVIDER);
    return NextResponse.json(await getProviderProfile(user.id));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireRole(UserRoleType.PROVIDER);
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    return NextResponse.json(await updateProviderProfile(user.id, body));
  } catch (error) {
    return handleAuthError(error);
  }
}
