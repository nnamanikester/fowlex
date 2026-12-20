import { NextResponse } from "next/server";

import { apiRoute, HttpError } from "@/lib/auth/guard";
import { requireSelf } from "@/lib/auth/self";
import { LATER_COOKIE, snoozeTwoStep } from "@/lib/auth/two-step";

/**
 * "Not now" on the two-step prompt, while they still may: the week starts the first time, and the
 * prompt rests for a day.
 */
export const POST = apiRoute(async () => {
  const user = await requireSelf();
  if (user.twoStep !== "grace") throw new HttpError(409, "not_now_over", "It's time to set up two-step sign-in.");
  const until = await snoozeTwoStep(user.accountId);
  const response = NextResponse.json({ until: until.toISOString() });
  response.cookies.set({
    name: LATER_COOKIE,
    value: "1",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 24 * 60 * 60,
  });
  return response;
});
