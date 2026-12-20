import { NextResponse } from "next/server";

import { logAdminEvent } from "@/lib/admin/audit";
import { cookies } from "next/headers";

import { endAdminDevice } from "@/lib/admin/devices";
import { adminRoute, getAdmin } from "@/lib/admin/guard";
import { ADMIN_COOKIE, clearedAdminCookie, clearedPendingCookie, verifyAdminSession } from "@/lib/admin/session";

/** Signs out of the console in this browser, logged for whoever it was. */
export const DELETE = adminRoute(async () => {
  const admin = await getAdmin();
  if (admin) {
    await logAdminEvent("sign_out", admin);
    const claims = await verifyAdminSession((await cookies()).get(ADMIN_COOKIE)?.value);
    if (claims?.sessionId) await endAdminDevice(admin.id, claims.sessionId);
  }
  const response = new NextResponse(null, { status: 204 });
  response.cookies.set(clearedAdminCookie);
  response.cookies.set(clearedPendingCookie);
  return response;
});
