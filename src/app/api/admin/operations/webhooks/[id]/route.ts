import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { replayWebhook } from "@/lib/operations/service";

/**
 * Replays a Paystack event that failed or never finished (operations.run), through the same
 * handler: it confirms with Paystack and records each payment once. Audited.
 */
export const POST = adminRoute(
  async (_request: Request, { params }: RouteContext<"/api/admin/operations/webhooks/[id]">) => {
    await requireAdminPermission("operations.run");
    return NextResponse.json(await replayWebhook((await params).id));
  },
);
