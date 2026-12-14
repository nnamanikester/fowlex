import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { createDeal, endDeal } from "@/lib/billing/deals";

type Context = RouteContext<"/api/admin/businesses/[id]/deal">;

const bodyOf = async (request: Request) => ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;

/**
 * Agrees a deal with the business: `{ kind, value, applies, startsAt, endsAt, reason }` (value in
 * kobo for a fixed price, whole percent for a percentage). It replaces any open deal.
 */
export const POST = adminRoute(async (request: Request, { params }: Context) => {
  await requireAdminPermission("deal.create");
  return NextResponse.json(await createDeal((await params).id, await bodyOf(request)), { status: 201 });
});

/** Ends the business's open deal now, with `{ reason }`. */
export const DELETE = adminRoute(async (request: Request, { params }: Context) => {
  await requireAdminPermission("deal.create");
  await endDeal((await params).id, await bodyOf(request));
  return new NextResponse(null, { status: 204 });
});
