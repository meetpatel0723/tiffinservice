import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { deleteSetting, upsertSetting } from "@/lib/admin/settings";
import { recordAdminAction } from "@/lib/admin/shared";
import { getClientIp } from "@/lib/auth/rate-limit";

type Ctx = RouteContext<"/api/admin/settings/[key]">;

export async function PUT(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission("settings.manage");
    const { key } = await ctx.params;
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    const result = await upsertSetting(key, body, user.id);
    await recordAdminAction({
      adminUserId: user.id,
      action: "settings.update",
      entityType: "PlatformSetting",
      entityId: key,
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(request: NextRequest, ctx: Ctx) {
  try {
    const user = await requirePermission("settings.manage");
    const { key } = await ctx.params;
    const result = await deleteSetting(key);
    await recordAdminAction({
      adminUserId: user.id,
      action: "settings.delete",
      entityType: "PlatformSetting",
      entityId: key,
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleAuthError(error);
  }
}
