import { NextResponse, type NextRequest } from "next/server";
import { UserRoleType } from "@/generated/prisma/client";
import { requireProviderBusinessAccess, requireRole } from "@/lib/auth/guards";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { deleteDocument, updateDocument } from "@/lib/provider/verification";

type Ctx = RouteContext<"/api/provider/businesses/[id]/documents/[documentId]">;

async function resolve(user: { providerProfile?: { id: string } | null }, id: string) {
  await requireProviderBusinessAccess(id);
  return user.providerProfile?.id ?? null;
}

export async function PATCH(request: NextRequest, ctx: Ctx) {
  try {
    const { id, documentId } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = await resolve(user, id);
    if (!profileId) return jsonError(403, "Provider profile not found");
    const body = await request.json().catch(() => null);
    if (!body) return jsonError(400, "Invalid request body");
    return NextResponse.json(await updateDocument(profileId, id, documentId, body));
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(_request: NextRequest, ctx: Ctx) {
  try {
    const { id, documentId } = await ctx.params;
    const user = await requireRole(UserRoleType.PROVIDER);
    const profileId = await resolve(user, id);
    if (!profileId) return jsonError(403, "Provider profile not found");
    return NextResponse.json(await deleteDocument(profileId, id, documentId));
  } catch (error) {
    return handleAuthError(error);
  }
}
