import { NextResponse } from "next/server";

import { adminRoute } from "@/lib/admin/guard";
import { clearedAdminCookie } from "@/lib/admin/session";

/**
 * Where an admin page sends someone whose session has ended though its cookie is still validly
 * signed (turned off, authenticator reset): clear it, then on to sign in.
 */
export const GET = adminRoute(async (request: Request) => {
  const response = NextResponse.redirect(new URL("/sign-in?reason=expired", request.url));
  response.cookies.set(clearedAdminCookie);
  return response;
});
