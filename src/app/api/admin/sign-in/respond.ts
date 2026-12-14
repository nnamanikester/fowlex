import { NextResponse } from "next/server";

import { ADMIN_LOCK_AFTER, type Refusal } from "@/lib/admin/service";
import {
  adminCookie,
  clearedPendingCookie,
  type PendingClaims,
  pendingCookie,
  signAdminSession,
  signPending,
} from "@/lib/admin/session";

/** A refusal from a sign-in step, in words, with its status. */
export function refused(refusal: Refusal, wrong: string) {
  if (refusal.reason === "locked")
    return error(
      429,
      "locked",
      `Too many wrong tries. Sign-in is paused for ${refusal.minutes} minute${refusal.minutes === 1 ? "" : "s"}.`,
    );
  if (refusal.reason === "disabled") return error(403, "disabled", "This account is turned off. Ask a super admin.");
  if (refusal.reason === "start-again") {
    const response = error(401, "start_again", "Your sign-in timed out. Start again with your email and password.");
    response.cookies.set(clearedPendingCookie);
    return response;
  }
  return error(401, "invalid", `${wrong} After ${ADMIN_LOCK_AFTER} wrong tries in a row, sign-in pauses for a while.`);
}

export function error(status: number, code: string, message: string, field?: string) {
  return NextResponse.json({ error: { code, message, field } }, { status });
}

/** The body as an object, or null for anything that isn't a JSON object. */
export async function bodyOf(request: Request): Promise<Record<string, unknown> | null> {
  const body: unknown = await request.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}

/** Signed in: the session cookie set, the pending one gone. */
export async function startSession(
  response: NextResponse,
  user: { _id: unknown; sessionVersion: number },
  now = new Date(),
) {
  const token = await signAdminSession(
    { adminId: String(user._id), sessionVersion: user.sessionVersion, authTime: Math.floor(now.getTime() / 1000) },
    now,
  );
  response.cookies.set(adminCookie(token));
  response.cookies.set(clearedPendingCookie);
  return response;
}

/** Password checked: a short-lived cookie that lets the person on to their code, or to enrol. */
export async function startPending(response: NextResponse, claims: PendingClaims) {
  response.cookies.set(pendingCookie(await signPending(claims)));
  return response;
}
