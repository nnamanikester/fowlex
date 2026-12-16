import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { archivePlan } from "@/lib/plans/catalog";

/** Archives a plan (`{ archived: true, reason }`) or restores it (`{ archived: false, reason }`). */
export const POST = adminRoute(async (request: Request, { params }: RouteContext<"/api/admin/plans/[key]/archive">) => {
  await requireAdminPermission("plans.edit");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  await archivePlan((await params).key, body);
  return new NextResponse(null, { status: 204 });
});
