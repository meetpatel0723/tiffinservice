import { NextResponse, type NextRequest } from "next/server";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { activateSubscription } from "@/lib/subscriptions/service";

type Ctx = RouteContext<"/api/internal/subscriptions/[id]/activate">;

/**
 * Internal activation endpoint for development/testing and future payment
 * verification flows. Protected by INTERNAL_JOB_SECRET — it is NOT reachable
 * by customers and cannot be used to mark anything as paid. In Phase 10 the
 * payment webhook/service should call `activateSubscription` (this endpoint or
 * the service directly) only after payment is verified.
 */
export async function POST(request: NextRequest, ctx: Ctx) {
  try {
    const secret = process.env.INTERNAL_JOB_SECRET;
    if (!secret) return jsonError(503, "Internal jobs are not configured");
    const auth = request.headers.get("authorization") ?? "";
    if (auth !== `Bearer ${secret}`) return jsonError(401, "Unauthorized");

    const { id } = await ctx.params;
    const result = await activateSubscription(id);
    return NextResponse.json({ data: result });
  } catch (error) {
    return handleAuthError(error);
  }
}
