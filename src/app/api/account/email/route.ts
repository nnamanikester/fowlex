import { NextResponse } from "next/server";

import { requestEmailChange } from "@/lib/auth/account";
import { apiRoute } from "@/lib/auth/guard";
import { requireSelf } from "@/lib/auth/self";
import { ipOf, limit, RULES } from "@/lib/rate-limit";
import { bodyOf } from "@/lib/request-body";

/** Starts moving to a new email `{ email }`: a code goes there, and the old address is told. */
export const POST = apiRoute(async (request: Request) => {
  const user = await requireSelf();
  await limit(RULES.emailCodeIp, ipOf(request));
  await limit(RULES.emailChangeAccount, user.accountId);
  const body = await bodyOf(request);
  return NextResponse.json(await requestEmailChange(user.accountId, body.email, new URL(request.url).origin));
});
