import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { bodyOf, error, logRefusal, refused, startSession } from "../respond";
import { logAdminEvent } from "@/lib/admin/audit";
import { adminRoute } from "@/lib/admin/guard";
import { ADMIN_PASSWORD_MIN, enrolWithPasskey, passkeyFailed, passkeySignedIn } from "@/lib/admin/service";
import { ADMIN_PENDING_COOKIE, verifyPending } from "@/lib/admin/session";
import { count1, ensureUnder, ipOf, RULES } from "@/lib/rate-limit";
import { authenticatePasskey, PasskeyError, registerPasskey, relyingPartyOf } from "@/lib/webauthn";
import { PlatformUserModel } from "@/models/platform-user";

/**
 * A passkey step of signing in to the console, `{ purpose, response }`:
 *
 * - "sign-in": a passkey on its own, from the sign-in page (it says who; both steps in one);
 * - "two-step": instead of the code, after the password (it must be that person's);
 * - "enrol": a first sign-in sets up a passkey instead of an authenticator app (`name`, and
 *   `password` after a one-time one). Ten recovery codes come back, shown once.
 *
 * A passkey whose use count went backwards may have been copied: refused and logged.
 */
export const POST = adminRoute(async (request: Request) => {
  const ip = ipOf(request);
  await ensureUnder(RULES.consoleSignInIp, ip);
  const body = (await bodyOf(request)) ?? {};
  const rp = relyingPartyOf(request, "Fowlex Admin");
  const pending =
    body.purpose === "two-step" || body.purpose === "enrol"
      ? await verifyPending((await cookies()).get(ADMIN_PENDING_COOKIE)?.value)
      : null;

  if (body.purpose === "enrol") {
    if (!pending || pending.stage !== "enrol") return refused({ ok: false, reason: "start-again" }, "");
    const owner = { type: "platform" as const, id: pending.adminId };
    const name = typeof body.name === "string" && body.name.trim() ? body.name : "Passkey";
    const result = await enrolWithPasskey(pending, { password: body.password }, () =>
      registerPasskey(owner, body.response as RegistrationResponseJSON, name, rp),
    );
    if (!result.ok) {
      if (result.reason === "weak-password")
        return error(400, "weak_password", `Use a password of at least ${ADMIN_PASSWORD_MIN} characters.`, "password");
      if (result.reason === "same-password")
        return error(400, "same_password", "Choose a new password, not the one you were given.", "password");
      if (result.reason !== "start-again") await count1(RULES.consoleSignInIp, ip);
      await logRefusal(result, { adminId: pending.adminId }, "enrolment");
      return refused(result, "That passkey couldn't be set up. Try again, or use an authenticator app.");
    }
    const who = { id: String(result.user._id), name: result.user.name, email: result.user.email };
    await logAdminEvent("passkey_added", who);
    return startSession(
      NextResponse.json(
        { home: "/", recoveryCodes: result.recoveryCodes },
        { headers: { "Cache-Control": "no-store" } },
      ),
      result.user,
      "passkey",
      { remember: pending.remember },
    );
  }

  if (body.purpose === "two-step" && (!pending || pending.stage !== "code"))
    return refused({ ok: false, reason: "start-again" }, "");
  let ownerId: string;
  try {
    const passkey = await authenticatePasskey(
      { type: "platform", id: pending?.adminId ?? null },
      body.response as AuthenticationResponseJSON,
      rp,
    );
    ownerId = String(passkey.ownerId);
  } catch (refusal) {
    if (!(refusal instanceof PasskeyError)) throw refusal;
    await count1(RULES.consoleSignInIp, ip);
    const whose = refusal.passkey?.ownerId ?? pending?.adminId;
    if (refusal.reason === "counter" && refusal.passkey) {
      console.warn("[passkey] use count went backwards", String(refusal.passkey._id));
      const user = await PlatformUserModel.findById(refusal.passkey.ownerId, { name: 1, email: 1 }).lean();
      if (user) await logAdminEvent("passkey_refused", { id: String(user._id), name: user.name, email: user.email });
    }
    if (pending && whose) {
      const counted = await passkeyFailed(pending.adminId);
      if (counted.ok === false && counted.reason === "locked") return refused(counted, "");
    }
    return error(
      401,
      "passkey_refused",
      refusal.reason === "unknown"
        ? "That passkey isn't one the console knows. Sign in with your email and password."
        : "That passkey didn't work. Try again, or use your email and password.",
    );
  }

  const result = await passkeySignedIn(ownerId);
  if (!result.ok) {
    await logRefusal(result, { adminId: ownerId }, "passkey");
    return refused(result, "");
  }
  return startSession(NextResponse.json({ home: "/", recoveryCodesLeft: null }), result.user, "passkey", {
    remember: pending ? pending.remember : body.remember === true,
  });
});
