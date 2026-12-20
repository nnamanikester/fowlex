import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { resetStaffPassword } from "@/lib/admin/staff";
import { bodyOf } from "@/lib/request-body";

/**
 * A new one-time password for a colleague who forgot theirs `{ reason }`: answered once, for the
 * person giving it to pass on. Their old password stops working at once.
 */
export const POST = adminRoute(async (request: Request, { params }: RouteContext<"/api/admin/staff/[id]/password">) => {
  await requireAdminPermission("staff.manage");
  const { reason } = await bodyOf(request);
  return NextResponse.json(await resetStaffPassword((await params).id, typeof reason === "string" ? reason : ""), {
    headers: { "Cache-Control": "no-store" },
  });
});
