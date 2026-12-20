import { NextResponse } from "next/server";

import { apiRoute } from "@/lib/auth/guard";
import { requireSelf } from "@/lib/auth/self";
import { passkeyOptions } from "@/lib/auth/two-step";
import { ipOf, limit, RULES } from "@/lib/rate-limit";
import { relyingPartyOf } from "@/lib/webauthn";

/** Starts adding a passkey on this device, for this host. */
export const POST = apiRoute(async (request: Request) => {
  const user = await requireSelf();
  await limit(RULES.passkeyIp, ipOf(request));
  const options = await passkeyOptions(
    { id: user.accountId, email: user.email, name: user.name },
    relyingPartyOf(request, "Fowlex"),
  );
  return NextResponse.json(options, { headers: { "Cache-Control": "no-store" } });
});
