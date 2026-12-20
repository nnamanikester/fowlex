import { NextResponse } from "next/server";

import { secondStepAccount, signInto } from "@/lib/auth/memberships";
import { checkSecondStep, methodsOf } from "@/lib/auth/two-step";
import { count1, ipOf, refusal429, RULES } from "@/lib/rate-limit";

const startAgain = () =>
  NextResponse.json(
    { error: { code: "start_again", message: "Your sign-in timed out. Start again with your email and password." } },
    { status: 401 },
  );

/** Which second steps the person signing in has: an authenticator code, a passkey, backup codes. */
export async function GET() {
  const account = await secondStepAccount();
  if (!account) return startAgain();
  const methods = await methodsOf(account._id);
  return NextResponse.json({
    name: account.name,
    methods: { code: methods.authenticator, passkey: methods.passkeys > 0, backup: methods.backupCodesLeft > 0 },
  });
}

/**
 * The second step after a password: `{ code }` from the authenticator app, or `{ backupCode }`.
 * Right, and they're signed in (or on to choose a business). Wrong ones count with wrong
 * passwords, for the account and the address.
 */
export async function POST(request: Request) {
  const account = await secondStepAccount();
  if (!account) return startAgain();
  const ip = ipOf(request);
  const busy = await refusal429(RULES.signInIp, ip, { count: false });
  if (busy) return busy;
  const body = (await request.json().catch(() => null)) as { code?: unknown; backupCode?: unknown } | null;
  const backup = typeof body?.backupCode === "string";
  if (typeof body?.code !== "string" && !backup)
    return NextResponse.json(
      { error: { code: "missing_fields", field: "code", message: "Enter the code from your authenticator app." } },
      { status: 400 },
    );

  const result = await checkSecondStep(
    String(account._id),
    backup ? { backupCode: body!.backupCode } : { code: body!.code },
  );
  if (!result.ok) {
    await count1(RULES.signInIp, ip);
    if (result.reason === "locked")
      return NextResponse.json(
        {
          error: {
            code: "locked",
            message: `Too many wrong tries. Try again in ${result.minutes} minute${result.minutes === 1 ? "" : "s"}.`,
          },
        },
        { status: 429, headers: { "Retry-After": String(result.minutes * 60) } },
      );
    return NextResponse.json(
      {
        error: {
          code: "wrong_code",
          field: "code",
          message: backup
            ? "That backup code isn't right, or it was used already."
            : "That code isn't right. Use the one your app shows now.",
        },
      },
      { status: 401 },
    );
  }
  return signInto(account, { method: "two-step" });
}
