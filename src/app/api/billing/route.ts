import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { billingOverview } from "@/lib/billing/checkout";

/** The business's billing: its subscription, price now, deal, the plans it may choose and its payments. Owners. */
export const GET = apiRoute(async () => {
  const actor = await requirePermission("settings.manage");
  return NextResponse.json(await billingOverview(actor.businessId));
});
