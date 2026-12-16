import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { bodyOf, error, logRefusal, refused, startSession } from "../../respond";
import { logAdminEvent } from "@/lib/admin/audit";
import { adminRoute } from "@/lib/admin/guard";
import { ADMIN_PASSWORD_MIN, confirmEnrolment } from "@/lib/admin/service";
import { count1, ensureUnder, ipOf, RULES } from "@/lib/rate-limit";
import { ADMIN_PENDING_COOKIE, verifyPending } from "@/lib/admin/session";

/**
 * Finishes setting up the authenticator: a code from it (and a new password, after a one-time one).
 * Signs the person in and answers their ten recovery codes, shown this once.
 */
export const POST = adminRoute(async (request: Request) => {
  const pending = await verifyPending((await cookies()).get(ADMIN_PENDING_COOKIE)?.value);
  if (!pending) return refused({ ok: false, reason: "start-again" }, "");
  const body = await bodyOf(request);
  if (typeof body?.code !== "string")
    return error(400, "missing_fields", "Enter the code your authenticator app shows.", "code");

  const ip = ipOf(request);
  await ensureUnder(RULES.consoleSignInIp, ip);
  const result = await confirmEnrolment(pending, { code: body.code, password: body.password });
  if (!result.ok) {
    if (result.reason === "weak-password")
      return error(400, "weak_password", `Use a password of at least ${ADMIN_PASSWORD_MIN} characters.`, "password");
    if (result.reason === "same-password")
      return error(400, "same_password", "Choose a new password, not the one you were given.", "password");
    if (result.reason !== "start-again") await count1(RULES.consoleSignInIp, ip);
    await logRefusal(result, { adminId: pending.adminId }, "enrolment");
    return refused(result, "That code isn't right. Check the app shows Fowlex Admin, and use the code showing now.");
  }
  const { user } = result;
  await logAdminEvent("authenticator_enrolled", { id: String(user._id), name: user.name, email: user.email });
  return startSession(
    NextResponse.json({ home: "/", recoveryCodes: result.recoveryCodes }, { headers: { "Cache-Control": "no-store" } }),
    user,
    "enrolment",
    { remember: pending.remember },
  );
});
