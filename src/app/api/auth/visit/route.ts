import { NextResponse } from "next/server";

import { openVisit } from "@/lib/admin/impersonate";
import { sessionCookie } from "@/lib/auth/jwt";

/**
 * Opens a support visit from the console's link (src/lib/admin/impersonate.ts): the session, as the
 * business's owner, marked as the visit and ending with it, then the app's home. A link that's
 * expired, used or for a visit that's over goes to sign in, opening nothing.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const opened = await openVisit(url.searchParams.get("token"));
  if (!opened) return NextResponse.redirect(new URL("/auth/login?reason=visit_expired", url), 303);
  const response = NextResponse.redirect(new URL("/", url), 303);
  const seconds = Math.max(1, Math.floor((opened.endsAt.getTime() - Date.now()) / 1000));
  response.cookies.set({ ...sessionCookie(opened.token), maxAge: seconds });
  return response;
}
