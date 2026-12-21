import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { dealTerms } from "@/lib/billing/deal-desk";

/** What a new deal for `businessId` is priced against: its plan's prices, interval, farms, VAT, current deal. */
export const GET = adminRoute(async (request: Request) => {
  await requireAdminPermission("deal.create");
  return NextResponse.json(await dealTerms(new URL(request.url).searchParams.get("businessId") ?? ""));
});
