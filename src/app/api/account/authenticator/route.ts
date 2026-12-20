import { NextResponse } from "next/server";

import { apiRoute } from "@/lib/auth/guard";
import { reauthenticate, requireSelf } from "@/lib/auth/self";
import { removeAuthenticator, startAuthenticator } from "@/lib/auth/two-step";
import { bodyOf } from "@/lib/request-body";

/** Starts setting up an authenticator app: the secret, as a QR code and as text. */
export const POST = apiRoute(async () => {
  const user = await requireSelf();
  return NextResponse.json(await startAuthenticator({ id: user.accountId, email: user.email }), {
    headers: { "Cache-Control": "no-store" },
  });
});

/** Removes the authenticator app (their password again), unless it's their last strong method. */
export const DELETE = apiRoute(async (request: Request) => {
  const user = await requireSelf();
  await reauthenticate(request, user, (await bodyOf(request)).password);
  await removeAuthenticator(user.accountId);
  return new Response(null, { status: 204 });
});
