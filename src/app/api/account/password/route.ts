import { NextResponse } from "next/server";

import { changePassword } from "@/lib/auth/account";
import { apiRoute, HttpError } from "@/lib/auth/guard";
import { sessionCookie, signSession } from "@/lib/auth/jwt";
import { requireSelf } from "@/lib/auth/self";
import { connectDb } from "@/lib/db";
import { count1, ensureUnder, ipOf, RULES } from "@/lib/rate-limit";
import { bodyOf } from "@/lib/request-body";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { UserModel } from "@/models/user";

/**
 * Changes the password `{ current, next }`: every other device is signed out and this one stays,
 * with a fresh session. Wrong current passwords count with wrong sign-in passwords.
 */
export const POST = apiRoute(async (request: Request) => {
  const user = await requireSelf();
  const ip = ipOf(request);
  await ensureUnder(RULES.signInIp, ip);
  const body = await bodyOf(request);
  let sessionVersion: number;
  try {
    ({ sessionVersion } = await changePassword(
      user.accountId,
      { current: body.current, next: body.next },
      { keep: user.sessionId, origin: new URL(request.url).origin },
    ));
  } catch (error) {
    if (error instanceof HttpError && error.code === "wrong_password") await count1(RULES.signInIp, ip);
    throw error;
  }
  await connectDb();
  const member = (await UserModel.findById(user.id, { sessionVersion: 1 }).setOptions(ALL_BUSINESSES).lean())!;
  const response = NextResponse.json({ changed: true });
  response.cookies.set(
    sessionCookie(
      await signSession({
        userId: user.id,
        accountId: user.accountId,
        sessionVersion,
        memberVersion: member.sessionVersion,
        role: user.role,
        ...(user.sessionId && { sessionId: user.sessionId }),
      }),
    ),
  );
  return response;
});
