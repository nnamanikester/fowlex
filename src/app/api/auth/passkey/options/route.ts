import { NextResponse } from "next/server";

import { secondStepAccount } from "@/lib/auth/memberships";
import { ipOf, refusal429, RULES } from "@/lib/rate-limit";
import { authenticationOptions, relyingPartyOf } from "@/lib/webauthn";

/**
 * Starts signing in with a passkey: `{ purpose: "sign-in" }` for anyone (the passkey says who,
 * from the sign-in page or the browser's autofill), or `"two-step"` after a password, offering
 * only that person's passkeys.
 */
export async function POST(request: Request) {
  const busy = await refusal429(RULES.passkeyIp, ipOf(request));
  if (busy) return busy;
  const body = (await request.json().catch(() => null)) as { purpose?: unknown } | null;
  let ownerId: string | null = null;
  if (body?.purpose === "two-step") {
    const account = await secondStepAccount();
    if (!account)
      return NextResponse.json(
        {
          error: { code: "start_again", message: "Your sign-in timed out. Start again with your email and password." },
        },
        { status: 401 },
      );
    ownerId = String(account._id);
  }
  const options = await authenticationOptions({ type: "account", id: ownerId }, relyingPartyOf(request, "Fowlex"));
  return NextResponse.json(options, { headers: { "Cache-Control": "no-store" } });
}
