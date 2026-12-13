import { NextResponse, type NextRequest } from "next/server";
import { handleAuthError } from "@/lib/auth/http";
import { listFoodItems, parseFoodItemQuery } from "@/lib/discovery/food";

export async function GET(request: NextRequest) {
  try {
    const query = parseFoodItemQuery(request.nextUrl.searchParams);
    return NextResponse.json(await listFoodItems(query));
  } catch (error) {
    return handleAuthError(error);
  }
}
