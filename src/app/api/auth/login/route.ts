import { NextResponse } from "next/server";

import { askSecondStep, carryOnSigningUp, signInto } from "@/lib/auth/memberships";
import { methodsOf, strong } from "@/lib/auth/two-step";
import { LOCK_AFTER, login } from "@/lib/auth/service";
import { count1, ipOf, refusal429, RULES } from "@/lib/rate-limit";

/**
 * Signs in: checks the email and password, then sets the session cookie for their business, or,
 * for someone in several, lets them choose which to open (`choose: true`, on to /auth/choose).
 * Someone with two-step on goes to their second step first (`next: "two-step"`).
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { email?: unknown; password?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!email || !password) return error(400, "missing_fields", "Enter your email and password.");

  // Only wrong passwords count: ten from one address in ten minutes, and it waits out the rest.
  const ip = ipOf(request);
  const busy = await refusal429(RULES.signInIp, ip, { count: false });
  if (busy) return busy;

  const result = await login(email, password);
  if (!result.ok && (result.reason === "invalid" || result.reason === "locked")) await count1(RULES.signInIp, ip);
  if (!result.ok) {
    if (result.reason === "locked")
      return error(
        429,
        "locked",
        `Too many wrong passwords. Try again in ${result.minutes} minute${result.minutes === 1 ? "" : "s"}, or reset your password.`,
      );
    if (result.reason === "suspended")
      return error(
        403,
        "suspended",
        "Fowlex has paused this business for now, so nobody can sign in to it. Nothing in it is lost. Write to support@fowlex.com to find out more.",
      );
    if (result.reason === "disabled")
      return error(403, "disabled", "This account is turned off. Ask a partner at your farm to turn it back on.");
    return error(
      401,
      "invalid_credentials",
      `That email and password don't match. After ${LOCK_AFTER} tries in a row, sign-in pauses for a while.`,
    );
  }

  if (result.signup) return carryOnSigningUp(result.account);
  // Two-step on: the password alone opens nothing, the second step comes next.
  const methods = await methodsOf(result.account._id);
  if (strong(methods)) return askSecondStep(result.account, methods);
  return signInto(result.account);
}

function error(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}
