import { NextResponse } from "next/server";

import { adminRoute, requireAdmin } from "@/lib/admin/guard";
import { staffPasskeyOptions } from "@/lib/admin/passkeys";
import { ipOf, limit, RULES } from "@/lib/rate-limit";
import { relyingPartyOf } from "@/lib/webauthn";

/** Starts adding a passkey for the signed-in staff member, for the console's host. */
export const POST = adminRoute(async (request: Request) => {
  const admin = await requireAdmin();
  await limit(RULES.passkeyIp, ipOf(request));
  return NextResponse.json(await staffPasskeyOptions(admin, relyingPartyOf(request, "Fowlex Admin")), {
    headers: { "Cache-Control": "no-store" },
  });
});
