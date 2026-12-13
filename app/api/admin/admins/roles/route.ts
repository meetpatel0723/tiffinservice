import { NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { listAdminPermissions, listAdminRoles } from "@/lib/admin/admins";

export async function GET() {
  try {
    await requirePermission("admin.roles.manage");
    const [roles, permissions] = await Promise.all([listAdminRoles(), listAdminPermissions()]);
    return NextResponse.json({ roles, permissions });
  } catch (error) {
    return handleAuthError(error);
  }
}
