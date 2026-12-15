import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { editPlan } from "@/lib/plans/admin";

/**
 * Saves a change to a plan: `{ plan, reason, move }`. A change to what businesses on it pay or get
 * makes a new version; `move` (now, renewal or never) says what happens to them.
 */
export const PATCH = adminRoute(async (request: Request, { params }: RouteContext<"/api/admin/plans/[key]">) => {
  await requireAdminPermission("plans.edit");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await editPlan((await params).key, body));
});
