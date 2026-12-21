import { NextResponse } from "next/server";

import { apiRoute, requirePermission } from "@/lib/auth/guard";
import { submitCount, waitingCounts } from "@/lib/inventory/counts";
import { pageAsk } from "@/lib/paging";

/** The store counts waiting to be checked, a page at a time: for those who put stock right. */
export const GET = apiRoute(async (request: Request) => {
  const actor = await requirePermission("inventory.write");
  return NextResponse.json(await waitingCounts(actor.farmId, pageAsk(new URL(request.url).searchParams)));
});

/** A walk round the store, counted: anyone who logs the farm's days can send one. Kept to check. */
export const POST = apiRoute(async (request: Request) => {
  const actor = await requirePermission("log.write");
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  return NextResponse.json(await submitCount(actor, body), { status: 201 });
});
