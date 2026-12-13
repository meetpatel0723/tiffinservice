import { NextResponse } from "next/server";
import { handleAuthError } from "@/lib/auth/http";
import { listFoodCategories } from "@/lib/discovery/food";

export async function GET() {
  try {
    return NextResponse.json({ data: await listFoodCategories() });
  } catch (error) {
    return handleAuthError(error);
  }
}
