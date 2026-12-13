import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { getVerificationRequest } from "@/lib/admin/verification";

type Ctx = RouteContext<"/api/admin/verification/[id]">;

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    await requirePermission("providers.review");
    const { id } = await ctx.params;
    return NextResponse.json(await getVerificationRequest(id));
  } catch (error) {
    return handleAuthError(error);
  }
}
