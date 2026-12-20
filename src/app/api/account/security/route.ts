import { NextResponse } from "next/server";

import { apiRoute } from "@/lib/auth/guard";
import { requireSelf, securityOf } from "@/lib/auth/self";

/** The person's Security page: two-step, their passkeys, authenticator, backup codes and devices. */
export const GET = apiRoute(async () => {
  const user = await requireSelf();
  return NextResponse.json(await securityOf(user), { headers: { "Cache-Control": "no-store" } });
});
