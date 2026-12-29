import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

import { headers } from "next/headers";
import { NextResponse } from "next/server";

import { type CurrentUser, getSessionUser } from "./current-user";
import { waitUntil } from "@vercel/functions";

import { currentActor, setActor, withAuditContext } from "@/lib/audit/context";
import { recordRequest } from "@/lib/usage/service";
import { noteOpened } from "@/lib/usage/opened";
import { currentBusiness, setBusiness, TenantError, withTenantContext } from "@/lib/tenancy/context";
import { can, type Permission, type Role } from "./permissions";
import { farmOptions } from "@/lib/farms/options";
import { FARM_HEADER, farmsWithin, ownFarm } from "@/lib/farms/view";
import { ACCOUNT_HEADER, BUSINESS_HEADER, NOT_THIS_SESSION } from "@/lib/offline/owner";
import { changedOnce } from "@/lib/offline/once";
import { readOnlyNow } from "@/lib/billing/subscriptions";
import { tagRequest } from "@/lib/observability/tags";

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

  /** Headers to answer with too (a 429's `Retry-After`). */
  headers?: Record<string, string>;
}

/** A refusal as the JSON answer every route gives: `{ error: { code, message, field, details } }`. */
export function errorResponse(error: HttpError) {
  return NextResponse.json(
    { error: { code: error.code, message: error.message, field: error.field, details: error.details } },
    { status: error.status, headers: error.headers },
  );
}

/** The signed-in person, or a 401. */
export async function requireSession(): Promise<CurrentUser> {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "unauthenticated", "Sign in first.");
  await refuseSomeoneElsesSave(user);
  // Every change for the rest of this request is logged as theirs (as Fowlex's, on a support
  // visit), and held to their business.
  setActor(
    user.visit
      ? { id: null, name: `${user.visit.byName} (Fowlex)`, origin: "system" }
      : { id: user.id, name: user.name, origin: user.role === "customer" ? "customer" : "person" },
  );
  setBusiness(user.businessId);
  // The day they opened Fowlex, once a day (never a support visit): the console's 12.5 figures.
  const noting = noteOpened(user);
  if (noting) waitUntil(noting);
  // What this request reports to Sentry (when it's on) carries their ids, never their name.
  await tagRequest({ businessId: user.businessId, userId: user.id, route: requests.getStore()?.path, app: "app" });
  refuseOnReadOnlyVisit(user);
  refuseUntilTwoStep(user);
  await refuseWhenReadOnly(user);
  return actOn(user, await namedFarm());
}

/** The method and path of the API request being handled (set by apiRoute). */
const requests = new AsyncLocalStorage<{ method: string; path: string }>();

/**
 * What a read-only business may still change: paying (billing), the farm in view, what it has
 * seen, that someone opened it from their home screen, its customers' own portal (a customer
 * paying the farm), and the help centre (answering "Was this helpful?", asking Fowlex for help:
 * never the books). Signing in and out, and the
 * account, are under /api/auth, which never asks for a business; exports are reads.
 */
export const READ_ONLY_ALLOWED = [
  "/api/billing",
  // The person's own sign-in: two-step, passkeys and devices.
  "/api/account",
  "/api/farms/current",
  "/api/activity/seen",
  "/api/home-screen",
  "/api/portal",
  "/api/help",
  // Putting Fowlex's message away changes nothing of the business's.
  "/api/announcements",
  // The business's own money stays its own: it can still withdraw it (asking, an owner's approval
  // or calling one off, the two-step code and the withdrawal PIN). Topping up, changing the bank
  // account or the withdrawal settings, and paying suppliers wait until it's paid.
  "/api/wallet/withdrawals",
  "/api/wallet/code",
  "/api/wallet/pin",
  // Its first bank account only, so a withdrawal has somewhere to go: the route refuses a change
  // to one already set (readOnlyRefusal).
  "/api/wallet/bank",
];

/**
 * Someone who must use two-step sign-in and is past their "Not now" days: nothing but setting it
 * up (their own account's routes) until it's done. Reads are refused too: the app shows the setup.
 */
export const TWO_STEP_ALLOWED = ["/api/account", "/api/auth"];

function refuseUntilTwoStep(user: CurrentUser) {
  const request = requests.getStore();
  if (user.twoStep !== "due") return;
  if (request && TWO_STEP_ALLOWED.some((p) => request.path === p || request.path.startsWith(`${p}/`))) return;
  throw new HttpError(
    403,
    "two_step_required",
    "Set up two-step sign-in to carry on. It keeps your business's money safe, and takes a minute.",
  );
}

/**
 * A change (anything but a read) during a read-only support visit: a 403, whatever the business.
 * Ending the visit (/api/auth/visit/end) reads the session itself, so it's never refused.
 */
function refuseOnReadOnlyVisit(user: CurrentUser) {
  const request = requests.getStore();
  if (!user.visit?.readOnly || !request || ["GET", "HEAD", "OPTIONS"].includes(request.method)) return;
  throw new HttpError(
    403,
    "visit_read_only",
    "You're looking as this business, read-only: nothing can be saved. Ask for a visit that can change things if you need to.",
  );
}

/** A business that didn't pay (src/lib/billing/status.ts isReadOnly) sees everything and changes nothing. */
export const readOnlyRefusal = () =>
  new HttpError(
    403,
    "read_only",
    "Fowlex is read-only for your business until the subscription is paid. Everything you recorded is here, and comes back to life as soon as it's paid.",
    undefined,
    { billing: "/settings/billing" },
  );

/** A change (anything but a read) to an API outside READ_ONLY_ALLOWED, from a read-only business: a 403. */
async function refuseWhenReadOnly(user: CurrentUser) {
  const request = requests.getStore();
  if (!request || ["GET", "HEAD", "OPTIONS"].includes(request.method)) return;
  if (READ_ONLY_ALLOWED.some((p) => request.path === p || request.path.startsWith(`${p}/`))) return;
  if (await readOnlyNow(user.businessId)) throw readOnlyRefusal();
}

/** The farm a request says it's for (a record's farm, or the one chosen in a form), if any. */
/**
 * A save sent from the phone's outbox names who made it and in which business (the outbox only
 * sends a person's own, but another tab may have signed someone else in, or switched business,
 * since): under any other session it's refused, never written, and the phone keeps it for them.
 */
async function refuseSomeoneElsesSave(user: CurrentUser) {
  let account: string | null;
  let business: string | null;
  try {
    const sent = await headers();
    account = sent.get(ACCOUNT_HEADER);
    business = sent.get(BUSINESS_HEADER);
  } catch {
    return; // Outside a request: nothing was sent from a phone.
  }
  if ((account && account !== user.accountId) || (business && business !== user.businessId))
    throw new HttpError(
      409,
      NOT_THIS_SESSION,
      "This was saved on this phone by someone else, or in another business. It stays on the phone and sends when they're signed in there.",
    );
}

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
 * Every handler starts with requireSession(), requireRole() or requirePermission(), which also
 * refuses a change from a business that only reads (it didn't pay): a 403 `read_only`.
 *
 * A query that reached for another business's records is a bug in Fowlex, never the caller's doing:
 * it's logged and answered as "not found", so it reveals nothing.
 */
export function apiRoute<Args extends unknown[]>(handler: (...args: Args) => Promise<Response>) {
  return (...args: Args): Promise<Response> => {
    const request = args[0] instanceof Request ? args[0] : null;
    const handle = () => handled(handler, args);
    return request ? requests.run({ method: request.method, path: new URL(request.url).pathname }, handle) : handle();
  };
}

/**
 * A request that went through, by a person or customer of a business (never Fowlex's support on a
 * visit, a job or Paystack): counted for its area's usage (src/lib/usage), after the answer.
 */
function countUsage(response: Response) {
  const request = requests.getStore();
  const origin = currentActor()?.origin;
  if (!request || response.status >= 400 || (origin !== "person" && origin !== "customer")) return;
  const counting = recordRequest(currentBusiness(), request.path);
  if (counting) waitUntil(counting);
}

function handled<Args extends unknown[]>(handler: (...args: Args) => Promise<Response>, args: Args) {
  return withAuditContext(() =>
    withTenantContext(async () => {
      try {
        // A change sent twice from a phone's outbox runs once (src/lib/offline/once.ts).
        const request = args[0] instanceof Request ? args[0] : null;
        const response = await changedOnce(request, () => handler(...args));
        countUsage(response);
        return response;
      } catch (error) {
        if (error instanceof HttpError) return errorResponse(error);
        if (error instanceof TenantError) {
          console.error(error);
          return NextResponse.json({ error: { code: "not_found", message: "Not found." } }, { status: 404 });
        }
        throw error;
      }
    }),
  );
}
