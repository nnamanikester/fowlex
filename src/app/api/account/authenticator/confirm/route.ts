import { NextResponse } from "next/server";

import { apiRoute } from "@/lib/auth/guard";
import { requireSelf } from "@/lib/auth/self";
import { confirmAuthenticator } from "@/lib/auth/two-step";
import { bodyOf } from "@/lib/request-body";

/** Turns the authenticator on with a code from it; backup codes come back once, with a first method. */
export const POST = apiRoute(async (request: Request) => {
  const user = await requireSelf();
  return NextResponse.json(await confirmAuthenticator(user.accountId, (await bodyOf(request)).code), {
    headers: { "Cache-Control": "no-store" },
  });
});
