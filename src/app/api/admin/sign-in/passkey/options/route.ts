import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { bodyOf, refused } from "../../respond";
import { adminRoute } from "@/lib/admin/guard";
import { pendingUser } from "@/lib/admin/service";
import { ADMIN_PENDING_COOKIE, verifyPending } from "@/lib/admin/session";
import { ipOf, limit, RULES } from "@/lib/rate-limit";
import { authenticationOptions, registrationOptions, relyingPartyOf } from "@/lib/webauthn";

/**
 * Starts a passkey step of signing in to the console, `{ purpose }`: "sign-in" for anyone (the
 * passkey says who), "two-step" after the password (that person's passkeys only), or "enrol" to
 * make one at a first sign-in instead of an authenticator app.
 */
export const POST = adminRoute(async (request: Request) => {
  await limit(RULES.passkeyIp, ipOf(request));
  const { purpose } = (await bodyOf(request)) ?? {};
  const rp = relyingPartyOf(request, "Fowlex Admin");
  const noStore = { headers: { "Cache-Control": "no-store" } };
  if (purpose !== "two-step" && purpose !== "enrol")
    return NextResponse.json(await authenticationOptions({ type: "platform", id: null }, rp), noStore);

  const pending = await verifyPending((await cookies()).get(ADMIN_PENDING_COOKIE)?.value);
  const stage = purpose === "enrol" ? "enrol" : "code";
  const user = pending?.stage === stage ? await pendingUser(pending) : null;
  if (!user || (stage === "enrol" && user.totpEnabledAt)) return refused({ ok: false, reason: "start-again" }, "");
  const owner = { type: "platform" as const, id: user._id };
  return NextResponse.json(
    stage === "enrol"
      ? await registrationOptions(owner, { email: user.email, name: user.name }, rp)
      : await authenticationOptions(owner, rp),
    noStore,
  );
});
