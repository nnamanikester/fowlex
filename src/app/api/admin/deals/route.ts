import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { dealsInForce } from "@/lib/billing/deals";

/** Every deal in force now, across businesses, soonest to end first. */
export const GET = adminRoute(async () => {
  await requireAdminPermission("deal.create");
  return NextResponse.json({ deals: await dealsInForce() });
});
