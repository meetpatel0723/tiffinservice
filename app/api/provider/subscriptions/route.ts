import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireProviderBusinessAccess, requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { listProviderSubscriptions } from "@/lib/provider/subscriptions";

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = user.providerProfile?.id;
    if (!profileId) return jsonError(403, "Provider profile not found");

    const businessId = request.nextUrl.searchParams.get("businessId")?.trim() || undefined;
    if (businessId) await requireProviderBusinessAccess(businessId);

    return NextResponse.json(
      await listProviderSubscriptions(profileId, request.nextUrl.searchParams, businessId)
    );
  } catch (error) {
    return handleAuthError(error);
  }
}
