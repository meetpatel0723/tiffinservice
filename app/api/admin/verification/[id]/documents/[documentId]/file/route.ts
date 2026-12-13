import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { getProviderDocumentFile } from "@/lib/admin/verification";

type Ctx = RouteContext<"/api/admin/verification/[id]/documents/[documentId]/file">;

// Returns the document's file URL only to admins holding providers.review.
export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    await requirePermission("providers.review");
    const { id, documentId } = await ctx.params;
    return NextResponse.json(await getProviderDocumentFile(id, documentId));
  } catch (error) {
    return handleAuthError(error);
  }
}
