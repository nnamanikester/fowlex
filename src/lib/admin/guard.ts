import "server-only";

import { cache } from "react";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { NextResponse } from "next/server";

import { type AdminUser, ipOf, setAdmin, withAdminContext } from "./context";
import { type AdminAction, canAdmin } from "./permissions";
import { ADMIN_COOKIE, isAdminHost, verifyAdminSession } from "./session";
import { setActor, withAuditContext } from "@/lib/audit/context";
import { errorResponse, HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { tagRequest } from "@/lib/observability/tags";
import { asPlatform, TenantError } from "@/lib/tenancy/context";
import { PasskeyModel } from "@/models/passkey";
import { adminDeviceOpen } from "./devices";
import { type AdminRole, PlatformUserModel } from "@/models/platform-user";

export type { AdminUser };

/**
 * Whether this request came to the admin console's host. Never caught: while Next prerenders a
 * page, reading headers is how it learns the page depends on the request.
 */
export async function onAdminHost() {
  return isAdminHost((await headers()).get("host"));
}

/**
 * Reads the admin cookie, then checks the person in the database: still active, the same session
 * version (a turned-off member, a reset authenticator or a changed password ends it), and with an
 * authenticator in use. Fresh every request, never cached across them: the console is where
 * access changes must bite at once.
 */
async function lookUpAdmin(): Promise<AdminUser | null> {
  const claims = await verifyAdminSession((await cookies()).get(ADMIN_COOKIE)?.value);
  if (!claims) return null;
  await connectDb();
  const user = await PlatformUserModel.findById(claims.adminId, {
    name: 1,
    email: 1,
    role: 1,
    status: 1,
    sessionVersion: 1,
    totpEnabledAt: 1,
  }).lean();
  if (!user || user.status !== "active" || user.sessionVersion !== claims.sessionVersion) return null;
  // A device signed out from My account holds no session.
  if (!(await adminDeviceOpen(claims.sessionId, String(user._id)))) return null;
  // A strong second step in use: an authenticator, or a passkey.
  if (!user.totpEnabledAt && !(await PasskeyModel.exists({ ownerType: "platform", ownerId: user._id }))) return null;
  return { id: String(user._id), name: user.name, email: user.email, role: user.role as AdminRole };
}

/** Who is signed in to the console, once per request; null if nobody (or a business login). */
export const getAdmin = cache(lookUpAdmin);

/** The signed-in staff member, or a 401. For admin API routes (inside adminRoute). */
export async function requireAdmin(): Promise<AdminUser> {
  const admin = await getAdmin();
  if (!admin) throw new HttpError(401, "unauthenticated", "Sign in first.");
  // What they do is logged as theirs (adminAction), and changes they make to a business's
  // records are logged in its trail as Fowlex's.
  setAdmin(admin);
  setActor({ id: null, name: `${admin.name} (Fowlex)`, origin: "system" });
  // What this request reports to Sentry (when it's on): the staff member's id, from the console.
  await tagRequest({ userId: admin.id, app: "console" });
  return admin;
}

/**
 * The signed-in staff member if their role may do `action` (src/lib/admin/permissions.ts), or a
 * 403. Every admin route that does or shows something starts with it.
 */
export async function requireAdminPermission(action: AdminAction): Promise<AdminUser> {
  const admin = await requireAdmin();
  if (!canAdmin(admin.role, action)) throw new HttpError(403, "forbidden", "Your role can't do this.");
  return admin;
}

/** For admin pages: the signed-in staff member if their role may do `action`; else a 404 page. */
export async function requireAdminPagePermission(action: AdminAction): Promise<AdminUser> {
  const admin = await requireAdminPage();
  if (!canAdmin(admin.role, action)) notFound();
  return admin;
}

/**
 * For admin pages: the signed-in staff member. Anywhere but the admin host the console doesn't
 * exist (404); signed out, or ended, off to sign in through a route that clears the cookie.
 */
export async function requireAdminPage(): Promise<AdminUser> {
  if (!(await onAdminHost())) notFound();
  const admin = await getAdmin();
  if (!admin) redirect("/api/session/expired");
  return admin;
}

/**
 * Wraps an admin API route: it answers only on the admin host (404 anywhere else, so the console
 * can't be found from the app), runs across businesses on purpose (asPlatform), keeps where the
 * request came from for the admin audit log, and turns a guard's refusal into
 * `{ error: { code, message } }`.
 */
export function adminRoute<Args extends unknown[]>(handler: (...args: Args) => Promise<Response>) {
  return async (...args: Args): Promise<Response> => {
    const request = await headers();
    const from = { ip: ipOf(request), userAgent: request.get("user-agent")?.slice(0, 300) ?? null };
    return withAdminContext(from, () =>
      withAuditContext(() =>
        asPlatform(async () => {
          try {
            if (!isAdminHost(request.get("host"))) throw new HttpError(404, "not_found", "Not found.");
            return await handler(...args);
          } catch (error) {
            if (error instanceof HttpError) return errorResponse(error);
            if (error instanceof TenantError) {
              console.error(error);
              return NextResponse.json({ error: { code: "not_found", message: "Not found." } }, { status: 404 });
            }
            throw error;
          }
        }),
      ),
    );
  };
}
