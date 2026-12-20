import { NextResponse } from "next/server";

import { ipOf, refusal429, RULES } from "@/lib/rate-limit";

import { getSessionUser } from "@/lib/auth/current-user";
import { askSecondStep, startSession } from "@/lib/auth/memberships";
import { methodsOf, strong } from "@/lib/auth/two-step";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth/password";
import { homeFor, type Role } from "@/lib/auth/permissions";
import { acceptInvite, type AcceptResult } from "@/lib/users/service";

type Refusal = Extract<AcceptResult, { ok: false }>;

/** What each refusal says, and to which field. */
function refusal({ reason, minutes }: Refusal): [number, string, string | undefined, string] {
  switch (reason) {
    case "name":
      return [400, "invalid_name", "name", "Enter your name."];
    case "weak-password":
      return [400, "weak_password", "password", `Use ${PASSWORD_MIN} to ${PASSWORD_MAX} characters.`];
    case "password":
      return [401, "invalid_credentials", "password", "That isn't the password for this email."];
    case "locked":
      return [
        429,
        "locked",
        "password",
        `Too many wrong passwords. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}, or reset your password.`,
      ];
    case "disabled":
      return [403, "disabled", undefined, "This account is turned off, so it can't join."];
    case "already-member":
      return [409, "already_member", undefined, "You're already in this business. Sign in to open it."];
    default:
      return [
        400,
        "invalid_link",
        undefined,
        "This invite has expired, was cancelled or was already used. Ask for a new one.",
      ];
  }
}

/**
 * Accepts an invite and signs in to the business it's for: a new person makes their account; someone
 * who already signs in to Fowlex gives that password (or is signed in as that account already).
 */
export async function POST(request: Request) {
  const busy = await refusal429(RULES.inviteAcceptIp, ipOf(request));
  if (busy) return busy;
  const body = (await request.json().catch(() => ({}))) as { token?: unknown; name?: unknown; password?: unknown };
  const signedIn = await getSessionUser().catch(() => null);
  const result = await acceptInvite(
    String(body.token ?? ""),
    { name: String(body.name ?? ""), password: String(body.password ?? "") },
    { signedInAs: signedIn?.accountId ?? null },
  );
  if (!result.ok) {
    const [status, code, field, message] = refusal(result);
    return NextResponse.json({ error: { code, field, message } }, { status });
  }
  const { user, account } = result;
  // Someone who gave their password (not already signed in as themselves) with two-step on: their
  // second step first. They join either way; it opens once they've given it.
  if (signedIn?.accountId !== String(account._id)) {
    const methods = await methodsOf(account._id);
    if (strong(methods)) return askSecondStep(account, methods);
  }
  return startSession(NextResponse.json({ home: homeFor(user.role as Role) }), user, account);
}
