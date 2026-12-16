import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { endVisitsOf, startVisit, visitsOf } from "@/lib/admin/impersonate";

type Context = RouteContext<"/api/admin/businesses/[id]/visit">;

/** The business's support visits, newest first. */
export const GET = adminRoute(async (_request: Request, { params }: Context) => {
  await requireAdminPermission("businesses.read");
  return NextResponse.json({ visits: await visitsOf((await params).id) });
});

/**
 * Starts a visit (impersonate; `write: true` needs impersonate.write too), with a reason: the link
 * that opens it in the app, once, within two minutes.
 */
export const POST = adminRoute(async (request: Request, { params }: Context) => {
  await requireAdminPermission("impersonate");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await startVisit((await params).id, body), { status: 201 });
});

/** Ends every visit still on for the business. */
export const DELETE = adminRoute(async (_request: Request, { params }: Context) => {
  const admin = await requireAdminPermission("impersonate");
  return NextResponse.json({ ended: await endVisitsOf((await params).id, admin.name) });
});
