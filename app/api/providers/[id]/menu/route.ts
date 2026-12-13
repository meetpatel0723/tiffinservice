import { NextResponse, type NextRequest } from "next/server";
import { handleAuthError } from "@/lib/auth/http";
import { getProviderMenu } from "@/lib/discovery/food";

type Ctx = RouteContext<"/api/providers/[id]/menu">;

export async function GET(request: NextRequest, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    const date = request.nextUrl.searchParams.get("date") ?? undefined;
    return NextResponse.json(await getProviderMenu(id, date));
  } catch (error) {
    return handleAuthError(error);
  }
}
