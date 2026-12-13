import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { isFavoriteFoodItem, isFavoriteProvider } from "@/lib/customer/favorites";

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    const type = request.nextUrl.searchParams.get("type");
    const id = request.nextUrl.searchParams.get("id");

    if (type === "provider") {
      return NextResponse.json(await isFavoriteProvider(user.id, id ?? ""));
    }
    if (type === "foodItem") {
      return NextResponse.json(await isFavoriteFoodItem(user.id, id ?? ""));
    }
    return jsonError(400, "type must be 'provider' or 'foodItem'");
  } catch (error) {
    return handleAuthError(error);
  }
}
