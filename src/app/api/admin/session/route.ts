import { NextResponse } from "next/server";

import { adminRoute } from "@/lib/admin/guard";
import { clearedAdminCookie, clearedPendingCookie } from "@/lib/admin/session";

/** Signs out of the console in this browser. */
export const DELETE = adminRoute(async () => {
  const response = new NextResponse(null, { status: 204 });
  response.cookies.set(clearedAdminCookie);
  response.cookies.set(clearedPendingCookie);
  return response;
});
