import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { requireFeature } from "@/lib/plans/guard";
import { listRecurring } from "@/lib/recurring/service";

/** The farm's monthly repeats. */
export const GET = apiRoute(async () => {
  const actor = await requirePermission("expense.read");
  await requireFeature("recurring");
  return NextResponse.json(await listRecurring(actor.businessId));
});
