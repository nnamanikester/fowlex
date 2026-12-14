import { NextResponse } from "next/server";

import { logAdminEvent } from "@/lib/admin/audit";
import { adminRoute, getAdmin } from "@/lib/admin/guard";
import { clearedAdminCookie, clearedPendingCookie } from "@/lib/admin/session";

/** Signs out of the console in this browser, logged for whoever it was. */
export const DELETE = adminRoute(async () => {
  const admin = await getAdmin();
  if (admin) await logAdminEvent("sign_out", admin);
  const response = new NextResponse(null, { status: 204 });
  response.cookies.set(clearedAdminCookie);
  response.cookies.set(clearedPendingCookie);
  return response;
});
