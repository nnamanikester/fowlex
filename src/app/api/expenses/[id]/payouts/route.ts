import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { listPayouts } from "@/lib/payouts/service";

/** An expense's Paystack transfers, newest first. */
export const GET = apiRoute(async (_request: Request, context: RouteContext<"/api/expenses/[id]/payouts">) => {
  const actor = await requirePermission("expense.read");
  await requireFeature("online_payments");
  return NextResponse.json(await listPayouts(actor.businessId, (await context.params).id));
});
