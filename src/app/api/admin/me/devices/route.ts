import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { logAdminEvent } from "@/lib/admin/audit";
import { adminDevicesOf, endOtherAdminDevices } from "@/lib/admin/devices";
import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { ADMIN_COOKIE, adminCookie, signAdminSession, verifyAdminSession } from "@/lib/admin/session";

const claimsNow = async () => verifyAdminSession((await cookies()).get(ADMIN_COOKIE)?.value);

/** Where the signed-in staff member is signed in to the console, this device marked. */
export const GET = adminRoute(async () => {
  const admin = await requireAdmin();
  const claims = await claimsNow();
  return NextResponse.json(
    { devices: await adminDevicesOf(admin.id, claims?.sessionId) },
    { headers: { "Cache-Control": "no-store" } },
  );
});

/** Signs out every other device; this one stays, signed again. */
export const DELETE = adminRoute(async () => {
  const admin = await requireAdmin();
  const claims = await claimsNow();
  const sessionVersion = await endOtherAdminDevices(admin.id, claims?.sessionId);
  await logAdminEvent("signed_out_everywhere", admin);
  const response = new NextResponse(null, { status: 204 });
  if (claims)
    response.cookies.set(
      adminCookie(
        await signAdminSession({
          adminId: admin.id,
          sessionVersion,
          authTime: claims.authTime,
          remember: claims.remember,
          sessionId: claims.sessionId,
        }),
        claims.remember,
      ),
    );
  return response;
});
