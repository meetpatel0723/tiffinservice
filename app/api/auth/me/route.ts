import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { jsonError } from "@/lib/auth/http";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return jsonError(401, "Authentication required");
  return NextResponse.json({ user });
}
