import { NextResponse } from "next/server";

import { adminRoute, requireAdmin, requireAdminPermission } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";
import { HttpError } from "@/lib/auth/guard";
import { addPlan, plansForConsole } from "@/lib/plans/admin";

/** Every plan's current version, in order, with how many businesses are on each. */
export const GET = adminRoute(async () => {
  const admin = await requireAdmin();
  if (!canAdmin(admin.role, "plans.edit") && !canAdmin(admin.role, "subscription.change"))
    throw new HttpError(403, "forbidden", "Your role can't do this.");
  return NextResponse.json({ plans: await plansForConsole() });
});

/** Adds a plan: `{ plan, reason }`. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("plans.edit");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await addPlan(body), { status: 201 });
});
