import { NextResponse } from "next/server";

import { endVisit } from "@/lib/admin/impersonate";
import { getSessionUser } from "@/lib/auth/current-user";
import { clearedSessionCookie } from "@/lib/auth/jwt";

/** Ends the support visit this session is (from the app's banner), and the session with it. */
export async function POST() {
  const user = await getSessionUser();
  if (!user?.visit)
    return NextResponse.json({ error: { code: "not_found", message: "There's no visit to end." } }, { status: 404 });
  await endVisit(user.visit.id, user.visit.byName);
  const response = NextResponse.json({ ended: true });
  response.cookies.set(clearedSessionCookie);
  return response;
}
