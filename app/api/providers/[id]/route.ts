import { NextResponse, type NextRequest } from "next/server";
import { handleAuthError } from "@/lib/auth/http";
import { getProvider } from "@/lib/discovery/providers";

type Ctx = RouteContext<"/api/providers/[id]">;

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    return NextResponse.json(await getProvider(id));
  } catch (error) {
    return handleAuthError(error);
  }
}
