import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { movePreview } from "@/lib/plans/catalog";

/**
 * What saving `{ plan }` would do, before it's saved: a new version or not, and each business on the
 * plan with what it pays now and would pay on the new terms. Saves nothing.
 */
export const POST = adminRoute(async (request: Request, { params }: RouteContext<"/api/admin/plans/[key]/preview">) => {
  await requireAdminPermission("plans.edit");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await movePreview((await params).key, (body.plan ?? {}) as Record<string, unknown>));
});
