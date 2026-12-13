import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth/guards";
import { handleAuthError } from "@/lib/auth/http";
import { listReviews } from "@/lib/admin/reviews";

export async function GET(request: NextRequest) {
  try {
    await requirePermission("reviews.moderate");
    return NextResponse.json(await listReviews(request.nextUrl.searchParams));
  } catch (error) {
    return handleAuthError(error);
  }
}
