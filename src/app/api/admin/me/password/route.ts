import { NextResponse } from "next/server";

import { changeStaffPassword } from "@/lib/admin/account";
import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { adminCookie, ADMIN_COOKIE, signAdminSession, verifyAdminSession } from "@/lib/admin/session";
import { HttpError } from "@/lib/auth/guard";
import { count1, ensureUnder, ipOf, RULES } from "@/lib/rate-limit";
import { bodyOf } from "@/lib/request-body";
import { cookies } from "next/headers";

/**
 * Changes the signed-in staff member's password `{ current, next }`: every other session ends and
 * this one carries on, signed again. Wrong current passwords count with wrong sign-in tries.
 */
export const POST = adminRoute(async (request: Request) => {
  const admin = await requireAdmin();
  const ip = ipOf(request);
  await ensureUnder(RULES.consoleSignInIp, ip);
  const body = await bodyOf(request);
  let sessionVersion: number;
  try {
    ({ sessionVersion } = await changeStaffPassword(admin, { current: body.current, next: body.next }));
  } catch (error) {
    if (error instanceof HttpError && error.code === "wrong_password") await count1(RULES.consoleSignInIp, ip);
    throw error;
  }
  const claims = await verifyAdminSession((await cookies()).get(ADMIN_COOKIE)?.value);
  const response = NextResponse.json({ changed: true });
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
