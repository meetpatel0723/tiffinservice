import { NextResponse } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { getProviderDashboard } from "@/lib/provider/dashboard";

export async function GET() {
  try {
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = user.providerProfile?.id;
    if (!profileId) return jsonError(403, "Provider profile not found");
    return NextResponse.json(await getProviderDashboard(profileId));
  } catch (error) {
    return handleAuthError(error);
  }
}
