import "server-only";

import { headers } from "next/headers";
import { NextResponse } from "next/server";

import { type CurrentUser, getSessionUser } from "./current-user";
import { setActor, withAuditContext } from "@/lib/audit/context";
import { setBusiness, TenantError, withTenantContext } from "@/lib/tenancy/context";
import { can, type Permission, type Role } from "./permissions";
import { farmOptions } from "@/lib/farms/options";
import { FARM_HEADER, farmsWithin, ownFarm } from "@/lib/farms/view";

/** A refusal an API route turns into a JSON error. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** The form field the problem is about, so the form can show it there. */
    readonly field?: string,
    /** More for the client, e.g. the warnings to confirm. */
    readonly details?: unknown,
  ) {
    super(message);
  }
}

/** The signed-in person, or a 401. */
export async function requireSession(): Promise<CurrentUser> {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "unauthenticated", "Sign in first.");
  // Every change for the rest of this request is logged as theirs, and held to their business.
  setActor({ id: user.id, name: user.name, origin: user.role === "customer" ? "customer" : "person" });
  setBusiness(user.businessId);
  return actOn(user, await namedFarm());
}

/** The farm a request says it's for (a record's farm, or the one chosen in a form), if any. */
async function namedFarm() {
  try {
    return (await headers()).get(FARM_HEADER);
  } catch {
    // Called outside a request (a script, a test): no farm named.
    return null;
  }
}

/**
 * Someone at work on one farm of theirs: the farm named for a request while every farm is in view
 * (a batch on the second farm, or the farm picked in a form). A farm that isn't one of theirs is
 * refused, so a farm record is never written to a farm they can't reach. Nothing named, and they
 * stay as they are.
 */
export async function actOn(user: CurrentUser, chosen: string | null | undefined): Promise<CurrentUser> {
  if (!chosen) return user;
  const farm = ownFarm(farmsWithin(user.access, await farmOptions(user.businessId)), chosen);
  if (!farm) throw new HttpError(404, "not_found", "That farm isn't one of yours.", "farmId");
  return farm.id === user.farmId && !user.allFarms
    ? user
    : { ...user, farmId: farm.id, allFarms: false, noFarm: false };
}

/** The signed-in person if their role is one of `roles`, or a 403. */
export async function requireRole(...roles: Role[]): Promise<CurrentUser> {
  const user = await requireSession();
  if (!roles.includes(user.role)) throw new HttpError(403, "forbidden", "Your role can't do this.");
  return user;
}

/** The signed-in person if their role has `permission`, or a 403. */
export async function requirePermission(permission: Permission): Promise<CurrentUser> {
  const user = await requireSession();
  if (!can(user.role, permission)) throw new HttpError(403, "forbidden", "Your role can't do this.");
  return user;
}

/** The signed-in person, if their role has any one of these permissions; 403 otherwise. */
export async function requireAnyPermission(...permissions: Permission[]): Promise<CurrentUser> {
  const user = await requireSession();
  if (!permissions.some((p) => can(user.role, p))) throw new HttpError(403, "forbidden", "Your role can't do this.");
  return user;
}

/**
 * Wraps a route handler so a guard's refusal becomes `{ error: { code, message } }` with its
 * status, and so changes it makes are logged as the signed-in person's and held to their business.
 * Every handler starts with requireSession(), requireRole() or requirePermission().
 *
 * A query that reached for another business's records is a bug in Fowlex, never the caller's doing:
 * it's logged and answered as "not found", so it reveals nothing.
 */
export function apiRoute<Args extends unknown[]>(handler: (...args: Args) => Promise<Response>) {
  return (...args: Args): Promise<Response> =>
    withAuditContext(() =>
      withTenantContext(async () => {
        try {
          return await handler(...args);
        } catch (error) {
          if (error instanceof HttpError)
            return NextResponse.json(
              { error: { code: error.code, message: error.message, field: error.field, details: error.details } },
              { status: error.status },
            );
          if (error instanceof TenantError) {
            console.error(error);
            return NextResponse.json({ error: { code: "not_found", message: "Not found." } }, { status: 404 });
          }
          throw error;
        }
      }),
    );
}
