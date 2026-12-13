import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { getDashboardStats, getRecentActivity } from "@/lib/admin/dashboard";

export async function GET(request: NextRequest) {
  try {
    await requireRole(UserRoleType.ADMIN);
    const limit = Number.parseInt(request.nextUrl.searchParams.get("activityLimit") ?? "15", 10) || 15;
    const [stats, recentActivity] = await Promise.all([getDashboardStats(), getRecentActivity(limit)]);
    return NextResponse.json({ stats, recentActivity });
  } catch (error) {
    return handleAuthError(error);
  }
}
