import { NextResponse } from "next/server";
import { Types } from "mongoose";

import { endOtherDevices, openDevice } from "@/lib/auth/devices";
import { apiRoute } from "@/lib/auth/guard";
import { sessionCookie, signSession } from "@/lib/auth/jwt";
import { requireSelf } from "@/lib/auth/self";
import { logAccountEvent } from "@/lib/auth/service";
import { connectDb } from "@/lib/db";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { UserModel } from "@/models/user";

/**
 * Signs out everywhere else: every other device, in every business, at once. This device stays
 * signed in, with a fresh session.
 */
export const DELETE = apiRoute(async (request: Request) => {
  const user = await requireSelf();
  const sessionVersion = await endOtherDevices(user.accountId, user.sessionId);
  await connectDb();
  const member = (await UserModel.findById(user.id, { sessionVersion: 1 }).setOptions(ALL_BUSINESSES).lean())!;
  const sessionId =
    user.sessionId ??
    (await openDevice(
      { accountId: user.accountId, userId: user.id },
      { userAgent: request.headers.get("user-agent") ?? "" },
    ));
  const token = await signSession({
    userId: user.id,
    accountId: user.accountId,
    sessionVersion,
    memberVersion: member.sessionVersion,
    role: user.role,
    sessionId,
  });
  await logAccountEvent("signed_out_everywhere", new Types.ObjectId(user.accountId));
  const response = new NextResponse(null, { status: 204 });
  response.cookies.set(sessionCookie(token));
  return response;
});
