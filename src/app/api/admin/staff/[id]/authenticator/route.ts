import { NextResponse } from "next/server";

import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { resetAuthenticator } from "@/lib/admin/staff";

/**
 * Resets someone's way of signing in (a lost phone): their authenticator, passkeys and recovery
 * codes go, with a reason `{ reason }`. They set up a new one at their next sign-in.
 */
export const DELETE = adminRoute(
  async (request: Request, { params }: RouteContext<"/api/admin/staff/[id]/authenticator">) => {
    await requireAdminPermission("staff.manage");
    const body = (await request.json().catch(() => null)) as { reason?: unknown } | null;
    await resetAuthenticator((await params).id, typeof body?.reason === "string" ? body.reason : "");
    return new NextResponse(null, { status: 204 });
  },
);
