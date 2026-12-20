import { NextResponse } from "next/server";

import { logEvent } from "@/lib/audit/events";
import { getSessionUser } from "@/lib/auth/current-user";
import { endDevice } from "@/lib/auth/devices";
import { clearedAccountCookie, clearedSessionCookie } from "@/lib/auth/jwt";

/** Signs out of this browser by clearing the session cookie, logged for whoever it was. */
export async function DELETE() {
  const user = await getSessionUser().catch(() => null);
  if (user) {
    await logEvent("signed_out", { id: user.id, businessId: user.businessId, name: user.name, email: user.email });
    // This device leaves the Security page's list.
    if (user.sessionId) await endDevice(user.accountId, user.sessionId);
  }
  const response = new NextResponse(null, { status: 204 });
  response.cookies.set(clearedSessionCookie);
  response.cookies.set(clearedAccountCookie);
  return response;
}
