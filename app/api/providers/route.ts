import { NextResponse, type NextRequest } from "next/server";
import { handleAuthError } from "@/lib/auth/http";
import { listProviders, parseProviderQuery } from "@/lib/discovery/providers";

export async function GET(request: NextRequest) {
  try {
    const query = parseProviderQuery(request.nextUrl.searchParams);
    return NextResponse.json(await listProviders(query));
  } catch (error) {
    return handleAuthError(error);
  }
}
