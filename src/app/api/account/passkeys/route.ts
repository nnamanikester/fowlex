import { NextResponse } from "next/server";

import { apiRoute } from "@/lib/auth/guard";
import { requireSelf } from "@/lib/auth/self";
import { addPasskey } from "@/lib/auth/two-step";
import { bodyOf } from "@/lib/request-body";
import { relyingPartyOf } from "@/lib/webauthn";

/** Keeps a new passkey `{ response, name }`; backup codes come back once, with a first method. */
export const POST = apiRoute(async (request: Request) => {
  const user = await requireSelf();
  const body = await bodyOf(request);
  return NextResponse.json(
    await addPasskey(user.accountId, body.response, body.name, relyingPartyOf(request, "Fowlex")),
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
});
