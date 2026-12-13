import type { NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { handleLogin } from "@/lib/auth/handlers";

export async function POST(request: NextRequest) {
  return handleLogin(request, UserRoleType.ADMIN, { rateLimitKey: "admin-login", emailOnly: true, requireProfile: "adminProfile" });
}
