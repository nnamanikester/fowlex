import { headers } from "next/headers";
import { NextResponse } from "next/server";

import { openAdminDevice } from "@/lib/admin/devices";

import { logAdminEvent } from "@/lib/admin/audit";
import { ADMIN_LOCK_AFTER, normaliseEmail, type Refusal } from "@/lib/admin/service";
import { PlatformUserModel } from "@/models/platform-user";
import {
  adminCookie,
  clearedPendingCookie,
  type PendingClaims,
  pendingCookie,
  signAdminSession,
  signPending,
} from "@/lib/admin/session";

/**
 * Logs a failed step of a sign-in in the admin audit log, for the staff member it was (by id, from
 * the pending sign-in) or for the email typed. A refusal that only says "start again" isn't one.
 */
export async function logRefusal(refusal: Refusal, who: { adminId?: string; email?: string }, kind: string) {
  if (refusal.reason === "start-again") return;
  const user = await PlatformUserModel.findOne(
    who.adminId ? { _id: who.adminId } : { email: normaliseEmail(who.email ?? "") },
    { name: 1, email: 1 },
  ).lean();
  await logAdminEvent(
    refusal.reason === "locked" ? "sign_in_locked" : "sign_in_failed",
    user ? { id: String(user._id), name: user.name, email: user.email } : { email: who.email ?? "" },
    { kind: refusal.reason === "disabled" ? "turned_off" : kind },
  );
}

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

/** Signed in: logged, the session cookie set (for 30 days when they asked to be remembered), the pending one gone. */
export async function startSession(
  response: NextResponse,
  user: { _id: unknown; name: string; email: string; sessionVersion: number },
  kind: string,
  { remember = false, now = new Date() }: { remember?: boolean; now?: Date } = {},
) {
  await logAdminEvent("sign_in", { id: String(user._id), name: user.name, email: user.email }, { kind });
  // A new signed-in device, for My account's list.
  const userAgent = await headers()
    .then((h) => h.get("user-agent") ?? "")
    .catch(() => "");
  const method = kind === "passkey" ? "passkey" : kind === "password" ? "password" : "two-step";
  const sessionId = await openAdminDevice(String(user._id), { userAgent, method, remember, now });
  const token = await signAdminSession(
    {
      adminId: String(user._id),
      sessionId,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(now.getTime() / 1000),
      remember,
    },
    now,
  );
  response.cookies.set(adminCookie(token, remember));
  response.cookies.set(clearedPendingCookie);
  return response;
}

/** Password checked: a short-lived cookie that lets the person on to their code, or to enrol. */
export async function startPending(response: NextResponse, claims: PendingClaims) {
  response.cookies.set(pendingCookie(await signPending(claims)));
  return response;
}
