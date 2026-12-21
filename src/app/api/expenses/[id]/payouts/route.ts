import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { pageAsk } from "@/lib/paging";
import { requireFeature } from "@/lib/plans/guard";
import { listPayouts } from "@/lib/payouts/service";

/** An expense's Paystack transfers, newest first, a page at a time (`?page=`, `?size=`). */
export const GET = apiRoute(async (request: Request, context: RouteContext<"/api/expenses/[id]/payouts">) => {
  const actor = await requirePermission("expense.read");
  await requireFeature("online_payments");
  const ask = pageAsk(new URL(request.url).searchParams);
  return NextResponse.json(await listPayouts(actor.businessId, (await context.params).id, ask));
});
