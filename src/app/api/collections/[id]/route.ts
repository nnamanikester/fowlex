import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { checkCollection } from "@/lib/collections/service";

/** Has the money come into the transfer account? Checked with Paystack, and recorded when it has. */
export const GET = apiRoute(async (_request: Request, context: RouteContext<"/api/collections/[id]">) => {
  const actor = await requirePermission("invoice.read");
  await requireFeature("online_payments");
  return NextResponse.json(await checkCollection(actor.businessId, (await context.params).id));
});
