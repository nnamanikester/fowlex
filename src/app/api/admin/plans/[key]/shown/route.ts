import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { setShown } from "@/lib/plans/admin";

/** Shows or hides a plan on the sign-up and pricing pages: `{ public, reason }`. */
export const POST = adminRoute(async (request: Request, { params }: RouteContext<"/api/admin/plans/[key]/shown">) => {
  await requireAdminPermission("plans.edit");
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  await setShown((await params).key, body);
  return new NextResponse(null, { status: 204 });
});
