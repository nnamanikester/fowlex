import { NextResponse } from "next/server";

import { adminRoute, requireAdmin, requireAdminPermission } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";
import { HttpError } from "@/lib/auth/guard";
import { addPlan } from "@/lib/plans/admin";
import { planCatalog } from "@/lib/plans/catalog";

/**
 * Every plan's current version, in order (archived last), with its subscribers by version and the
 * monthly revenue it brings; the totals; and VAT, for the editor's price preview.
 */
export const GET = adminRoute(async () => {
  const admin = await requireAdmin();
  if (!canAdmin(admin.role, "plans.edit") && !canAdmin(admin.role, "subscription.change"))
    throw new HttpError(403, "forbidden", "Your role can't do this.");
  return NextResponse.json(await planCatalog());
});

/** Adds a plan: `{ plan, reason }`. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("plans.edit");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return NextResponse.json(await addPlan(body), { status: 201 });
});
