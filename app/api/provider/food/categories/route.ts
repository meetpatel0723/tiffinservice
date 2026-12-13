import { NextResponse } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { listFoodCategories } from "@/lib/provider/food";

export async function GET() {
  try {
    await requireRole(UserRoleType.PROVIDER);
    return NextResponse.json({ data: await listFoodCategories() });
  } catch (error) {
    return handleAuthError(error);
  }
}
