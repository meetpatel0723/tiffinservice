import { NextResponse, type NextRequest } from "next/server";
import { handleAuthError, jsonError } from "@/lib/auth/http";
import { processSubscriptionLifecycle } from "@/lib/subscriptions/service";

/**
 * Internal subscription scheduler. Intended to be invoked by a cron/scheduler
 * (e.g. Vercel Cron, GitHub Actions, or an external worker) with:
 *   Authorization: Bearer <INTERNAL_JOB_SECRET>
 * The secret is never exposed to customers or providers. If the env var is not
 * configured the endpoint is disabled.
 */
export async function POST(request: NextRequest) {
  try {
    const secret = process.env.INTERNAL_JOB_SECRET;
    if (!secret) return jsonError(503, "Internal jobs are not configured");
    const auth = request.headers.get("authorization") ?? "";
    if (auth !== `Bearer ${secret}`) return jsonError(401, "Unauthorized");

    const result = await processSubscriptionLifecycle();
    return NextResponse.json({ data: result });
  } catch (error) {
    return handleAuthError(error);
  }
}
