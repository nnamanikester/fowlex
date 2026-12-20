import { NextResponse } from "next/server";

import { profileOf, updateProfile } from "@/lib/auth/account";
import { apiRoute } from "@/lib/auth/guard";
import { requireSelf } from "@/lib/auth/self";
import { bodyOf } from "@/lib/request-body";

/** My account: name, email (and one waiting for its code), phone and whether there's a photo. */
export const GET = apiRoute(async () => {
  const user = await requireSelf();
  return NextResponse.json(await profileOf(user.accountId), { headers: { "Cache-Control": "no-store" } });
});

/** Changes the name or phone: `{ name?, phone? }`. */
export const PATCH = apiRoute(async (request: Request) => {
  const user = await requireSelf();
  const body = await bodyOf(request);
  return NextResponse.json(await updateProfile(user.accountId, { name: body.name, phone: body.phone }));
});
