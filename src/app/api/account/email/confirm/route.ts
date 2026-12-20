import { NextResponse } from "next/server";

import { confirmEmailChange } from "@/lib/auth/account";
import { apiRoute } from "@/lib/auth/guard";
import { requireSelf } from "@/lib/auth/self";
import { limit, RULES } from "@/lib/rate-limit";
import { bodyOf } from "@/lib/request-body";

/** Finishes the move with the code sent to the new address `{ code }`. */
export const POST = apiRoute(async (request: Request) => {
  const user = await requireSelf();
  await limit(RULES.emailConfirmAccount, user.accountId);
  const body = await bodyOf(request);
  return NextResponse.json(await confirmEmailChange(user.accountId, body.code, new URL(request.url).origin));
});
