import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { previewEdit } from "@/lib/plans/admin";

/** What saving `{ plan }` would do: a new version or not, and the businesses on the plan. Saves nothing. */
export const POST = adminRoute(async (request: Request, { params }: RouteContext<"/api/admin/plans/[key]/preview">) => {
  await requireAdminPermission("plans.edit");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await previewEdit((await params).key, (body.plan ?? {}) as Record<string, unknown>));
});
