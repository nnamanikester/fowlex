import { NextResponse } from "next/server";

import { adminRoute, requireAdmin, requireAdminPermission } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";
import { HttpError } from "@/lib/auth/guard";
import { editPlan } from "@/lib/plans/admin";
import { planDetail } from "@/lib/plans/catalog";

/** One plan: its current version, every version, who's on it and what each pays, and its history. */
export const GET = adminRoute(async (_request: Request, { params }: RouteContext<"/api/admin/plans/[key]">) => {
  const admin = await requireAdmin();
  if (!canAdmin(admin.role, "plans.edit") && !canAdmin(admin.role, "subscription.change"))
    throw new HttpError(403, "forbidden", "Your role can't do this.");
  return NextResponse.json(await planDetail((await params).key));
});

/**
 * Saves a change to a plan: `{ plan, reason, move }`. A change to what businesses on it pay or get
 * makes a new version; `move` (now, renewal or never) says what happens to them.
 */
export const PATCH = adminRoute(async (request: Request, { params }: RouteContext<"/api/admin/plans/[key]">) => {
  await requireAdminPermission("plans.edit");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await editPlan((await params).key, body));
});
