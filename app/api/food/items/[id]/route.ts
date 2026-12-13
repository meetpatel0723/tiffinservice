import { NextResponse, type NextRequest } from "next/server";
import { handleAuthError } from "@/lib/auth/http";
import { getFoodItem } from "@/lib/discovery/food";

type Ctx = RouteContext<"/api/food/items/[id]">;

export async function GET(request: NextRequest, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const providerBusinessId = request.nextUrl.searchParams.get("providerBusinessId") ?? undefined;
    return NextResponse.json(await getFoodItem(id, providerBusinessId));
  } catch (error) {
    return handleAuthError(error);
  }
}
