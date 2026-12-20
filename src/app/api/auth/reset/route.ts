import { NextResponse } from "next/server";

import { askSecondStep, signInto } from "@/lib/auth/memberships";
import { methodsOf, strong } from "@/lib/auth/two-step";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/auth/password";
import { resetPassword } from "@/lib/auth/service";
import { ipOf, refusal429, RULES } from "@/lib/rate-limit";

/**
 * Sets a new password from a reset link, then signs in with it (every other session, in every
 * business, has ended): into their business, or on to choose one when they have several.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { token?: unknown; password?: unknown } | null;
  const token = typeof body?.token === "string" ? body.token : "";
  const password = typeof body?.password === "string" ? body.password : "";

  const busy = await refusal429(RULES.resetIp, ipOf(request));
  if (busy) return busy;

  const result = await resetPassword(token, password, new Date(), { origin: new URL(request.url).origin });
  if (!result.ok)
    return result.reason === "weak-password"
      ? NextResponse.json(
          {
            error: {
              code: "weak_password",
              field: "password",
              message: `Use ${PASSWORD_MIN} to ${PASSWORD_MAX} characters.`,
            },
          },
          { status: 400 },
        )
      : NextResponse.json(
          {
            error: {
              code: "invalid_link",
              message: "This reset link has expired or was already used. Ask for a new one.",
            },
          },
          { status: 400 },
        );

  // A reset link proves the email, not the phone: two-step still comes next.
  const methods = await methodsOf(result.account._id);
  if (strong(methods)) return askSecondStep(result.account, methods);
  return signInto(result.account);
}
