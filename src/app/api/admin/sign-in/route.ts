import { NextResponse } from "next/server";

import { bodyOf, error, logRefusal, refused, startPending } from "./respond";
import { adminRoute } from "@/lib/admin/guard";
import { checkAdminPassword } from "@/lib/admin/service";

/**
 * Step one of signing in to the console: email and password. Right, and the answer says what comes
 * next (`code`, or `enrol` for someone with no authenticator yet), with a ten-minute cookie that
 * proves the password was given (and whether to keep them signed in for 30 days). Never a session: that takes a code. A wrong password is logged,
 * with the email typed.
 */
export const POST = adminRoute(async (request: Request) => {
  const body = await bodyOf(request);
  const email = typeof body?.email === "string" ? body.email : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!email || !password) return error(400, "missing_fields", "Enter your email and password.");

  const result = await checkAdminPassword(email, password);
  if (!result.ok) {
    await logRefusal(result, { email }, "password");
    return refused(result, "That email and password don't match.");
  }
  const { user, stage } = result;
  return startPending(NextResponse.json({ next: stage }), {
    adminId: String(user._id),
    sessionVersion: user.sessionVersion,
    stage,
    // "Keep me signed in", carried to the code step that starts the session.
    remember: body?.remember === true,
  });
});
