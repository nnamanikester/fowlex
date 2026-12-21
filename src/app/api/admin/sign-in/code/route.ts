import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { bodyOf, error, logRefusal, refused, startSession } from "../respond";
import { adminRoute } from "@/lib/admin/guard";
import { checkAdminCode } from "@/lib/admin/service";
import { count1, ensureUnder, ipOf, RULES } from "@/lib/rate-limit";
import { ADMIN_PENDING_COOKIE, verifyPending } from "@/lib/admin/session";

/**
 * Step two: the six-digit code from their authenticator app (`code`), or one of their recovery
 * codes (`recoveryCode`). Right, and they're signed in. Either way, it's logged.
 */
export const POST = adminRoute(async (request: Request) => {
  const pending = await verifyPending((await cookies()).get(ADMIN_PENDING_COOKIE)?.value);
  if (!pending) return refused({ ok: false, reason: "start-again" }, "");
  const body = await bodyOf(request);
  const recovery = typeof body?.recoveryCode === "string";
  if (typeof body?.code !== "string" && !recovery)
    return error(400, "missing_fields", "Enter the code from your authenticator app.", "code");
  const kind = recovery ? "recovery_code" : "code";

  const ip = ipOf(request);
  await ensureUnder(RULES.consoleSignInIp, ip);
  const result = await checkAdminCode(pending, recovery ? { recoveryCode: body!.recoveryCode } : { code: body!.code });
  if (!result.ok) {
    if (result.reason !== "start-again") await count1(RULES.consoleSignInIp, ip);
    await logRefusal(result, { adminId: pending.adminId }, kind);
    return refused(
      result,
      recovery
        ? "That recovery code isn't right, or it was used already."
        : "That code isn't right. Use the one your app shows now.",
    );
  }
  return startSession(
    NextResponse.json({ home: "/", recoveryCodesLeft: result.recoveryCodesLeft }),
    result.user,
    kind,
    { remember: pending.remember },
  );
});
