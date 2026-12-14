import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { reorderPlans } from "@/lib/plans/admin";

/** Puts the plans in an order: `{ keys, reason }`, first to last. */
export const POST = adminRoute(async (request: Request) => {
  await requireAdminPermission("plans.edit");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  await reorderPlans(body);
  return new NextResponse(null, { status: 204 });
});
