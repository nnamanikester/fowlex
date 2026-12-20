import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { dealHistory, moveDealDates } from "@/lib/billing/deal-desk";
import { bodyOf } from "@/lib/request-body";

type Context = RouteContext<"/api/admin/deals/[id]">;

/** One deal's story: every change, with who and why, and the payments it discounted. */
export const GET = adminRoute(async (_: Request, { params }: Context) => {
  await requireAdminPermission("deal.create");
  return NextResponse.json(await dealHistory((await params).id));
});

/** Moves a deal's dates: `{ startsAt?, endsAt (null: until changed), reason }`, audited. */
export const PATCH = adminRoute(async (request: Request, { params }: Context) => {
  await requireAdminPermission("deal.create");
  return NextResponse.json(await moveDealDates((await params).id, await bodyOf(request)));
});
