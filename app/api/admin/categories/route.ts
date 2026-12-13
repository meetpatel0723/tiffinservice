import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { createCategory, listCategories, reorderCategories } from "@/lib/admin/categories";
import { recordAdminAction } from "@/lib/admin/shared";
import { getClientIp } from "@/lib/auth/rate-limit";

export async function GET(request: NextRequest) {
  try {
    await requirePermission("food.manage");
    return NextResponse.json(await listCategories(request.nextUrl.searchParams));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requirePermission("food.manage");
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const result = await createCategory(body);
    await recordAdminAction({
      adminUserId: user.id,
      action: "category.create",
      entityType: "FoodCategory",
      entityId: result.id,
      metadata: { name: result.name },
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await requirePermission("food.manage");
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const result = await reorderCategories(body);
    await recordAdminAction({
      adminUserId: user.id,
      action: "category.reorder",
      metadata: { updated: result.updated },
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleAuthError(error);
  }
}
