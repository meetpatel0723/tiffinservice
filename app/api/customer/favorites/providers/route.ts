import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { isRecord } from "@/lib/auth/validation";
import {
  addFavoriteProvider,
  listFavoriteProviders,
  removeFavoriteProvider,
} from "@/lib/customer/favorites";

export async function GET() {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    return NextResponse.json({ data: await listFavoriteProviders(user.id) });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    const body = await request.json().catch(() => null);
    if (!isRecord(body)) return jsonError(400, "Invalid request body");
    const favorite = await addFavoriteProvider(user.id, body.providerBusinessId as string);
    return NextResponse.json(favorite, { status: 201 });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await requireRole(UserRoleType.CUSTOMER);
    const providerBusinessId = request.nextUrl.searchParams.get("providerBusinessId");
    const result = await removeFavoriteProvider(user.id, providerBusinessId ?? "");
    return NextResponse.json(result);
  } catch (error) {
    return handleAuthError(error);
  }
}
