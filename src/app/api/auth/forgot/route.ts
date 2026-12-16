import { NextResponse } from "next/server";

import { normaliseEmail, requestPasswordReset } from "@/lib/auth/service";
import { ipOf, refusal429, RULES } from "@/lib/rate-limit";

/**
 * Emails a reset link. Always answers the same way, whether or not the email has an account, so
 * the form can't be used to find out who uses Fowlex.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { email?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  if (!email)
    return NextResponse.json({ error: { code: "missing_fields", message: "Enter your email." } }, { status: 400 });
  // Counted whether or not the email has an account, so a refusal gives nothing away either.
  const busy =
    (await refusal429(RULES.forgotIp, ipOf(request))) ?? (await refusal429(RULES.forgotAccount, normaliseEmail(email)));
  if (busy) return busy;
  await requestPasswordReset(email, new URL(request.url).origin);
  return NextResponse.json({ sent: true });
}
