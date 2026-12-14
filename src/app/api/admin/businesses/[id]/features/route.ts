import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { businessFeatures, setOverride } from "@/lib/plans/overrides";

type Context = RouteContext<"/api/admin/businesses/[id]/features">;

/** What a business may use: its plan, and every override on it. */
export const GET = adminRoute(async (_request: Request, { params }: Context) => {
  await requireAdminPermission("businesses.read");
  return NextResponse.json(await businessFeatures((await params).id));
});

/**
 * Switches a feature for the business or sets one of its limits: `{ key, on }` or
 * `{ key, value }`, with `reason` and `endsAt` (null until changed).
 */
export const POST = adminRoute(async (request: Request, { params }: Context) => {
  await requireAdminPermission("features.override");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await setOverride((await params).id, body));
});
