import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { pageAsk } from "@/lib/paging";
import { requireFeature } from "@/lib/plans/guard";
import { listRecurring } from "@/lib/recurring/service";

/** The farm's monthly repeats, a page at a time (`?page=`, `?size=`), with what they come to a month. */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("expense.read");
  await requireFeature("recurring");
  const ask = pageAsk(new URL(request.url).searchParams);
  return NextResponse.json(await listRecurring(actor.businessId, ask));
});
