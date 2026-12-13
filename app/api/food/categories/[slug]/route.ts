import { NextResponse, type NextRequest } from "next/server";
import { handleAuthError } from "@/lib/auth/http";
import { getFoodCategory } from "@/lib/discovery/food";

type Ctx = RouteContext<"/api/food/categories/[slug]">;

export async function GET(_request: NextRequest, ctx: Ctx) {
  try {
    const { slug } = await ctx.params;
    return NextResponse.json(await getFoodCategory(slug));
  } catch (error) {
    return handleAuthError(error);
  }
}
