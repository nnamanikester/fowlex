import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { resetAuthenticator } from "@/lib/admin/staff";

/** Resets someone's authenticator (a lost phone): they set up a new one at their next sign-in. */
export const DELETE = adminRoute(
  async (_request: Request, { params }: RouteContext<"/api/admin/staff/[id]/authenticator">) => {
    await requireAdminPermission("staff.manage");
    await resetAuthenticator((await params).id);
    return new NextResponse(null, { status: 204 });
  },
);
