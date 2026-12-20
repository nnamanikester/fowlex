import type { AuthenticationResponseJSON } from "@simplewebauthn/server";
import { NextResponse } from "next/server";

import { carryOnSigningUp, membershipsOf, secondStepAccount, signInto } from "@/lib/auth/memberships";
import { logAccountEvent } from "@/lib/auth/service";
import { connectDb } from "@/lib/db";
import { count1, ipOf, refusal429, RULES } from "@/lib/rate-limit";
import { authenticatePasskey, PasskeyError, relyingPartyOf } from "@/lib/webauthn";
import { AccountModel } from "@/models/account";
import { OnboardingModel } from "@/models/onboarding";

const error = (status: number, code: string, message: string) =>
  NextResponse.json({ error: { code, message } }, { status });

/**
 * Signs in with a passkey: `{ purpose, response }` from the browser. On its own ("sign-in") the
 * passkey says who; as the second step ("two-step") it must be the person who gave the password.
 * Either way it counts as both steps. A passkey whose use count went backwards may have been
 * copied: refused, and logged in their businesses.
 */
export async function POST(request: Request) {
  const ip = ipOf(request);
  const busy = await refusal429(RULES.signInIp, ip, { count: false });
  if (busy) return busy;
  const body = (await request.json().catch(() => null)) as { purpose?: unknown; response?: unknown } | null;
  const twoStep = body?.purpose === "two-step";
  const pending = twoStep ? await secondStepAccount() : null;
  if (twoStep && !pending)
    return error(401, "start_again", "Your sign-in timed out. Start again with your email and password.");

  let ownerId: string;
  try {
    const passkey = await authenticatePasskey(
      { type: "account", id: pending ? String(pending._id) : null },
      body?.response as AuthenticationResponseJSON,
      relyingPartyOf(request, "Fowlex"),
    );
    ownerId = String(passkey.ownerId);
  } catch (refusal) {
    if (!(refusal instanceof PasskeyError)) throw refusal;
    await count1(RULES.signInIp, ip);
    if (refusal.reason === "counter" && refusal.passkey) {
      console.warn("[passkey] use count went backwards", String(refusal.passkey._id));
      await logAccountEvent("passkey_refused", refusal.passkey.ownerId, { by: "nobody" });
    }
    return error(
      401,
      "passkey_refused",
      refusal.reason === "unknown"
        ? "That passkey isn't one Fowlex knows here. Sign in with your email and password."
        : "That passkey didn't work. Try again, or sign in with your email and password.",
    );
  }

  await connectDb();
  const account = await AccountModel.findOneAndUpdate(
    { _id: ownerId, status: "active" },
    { lastLoginAt: new Date(), failedLogins: 0, lockedUntil: null },
    { returnDocument: "after" },
  );
  if (!account)
    return error(403, "disabled", "This account is turned off. Ask a partner at your farm to turn it back on.");
  if (!(await membershipsOf(account._id)).length) {
    if (await OnboardingModel.exists({ accountId: account._id, businessId: null })) return carryOnSigningUp(account);
    return error(403, "disabled", "This account isn't in a business you can open. Ask a partner at your farm.");
  }
  return signInto(account, { method: "passkey" });
}
