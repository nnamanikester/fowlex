import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { checkTopUp } from "@/lib/wallets/deposits";

/** Has the top-up come in? Asked of Paystack, and booked in the wallet when it has. */
export const GET = apiRoute(async (_request: Request, context: RouteContext<"/api/wallet/top-up/[id]">) => {
  const actor = await requirePermission("payment.write");
  await requireFeature("online_payments");
  return NextResponse.json(await checkTopUp(actor, (await context.params).id));
});
