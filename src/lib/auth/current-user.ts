import "server-only";

import { cache } from "react";
import { cacheLife } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { waitUntil } from "@vercel/functions";

import { deviceOpen } from "./devices";
import { SESSION_COOKIE, verifySession } from "./jwt";
import { twoStepDue } from "./two-step-state";
import type { Role } from "./permissions";
import { connectDb } from "@/lib/db";
import { farmOptions } from "@/lib/farms/options";
import { FARM_COOKIE, type FarmAccess, resolveFarm } from "@/lib/farms/view";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { noteOpened } from "@/lib/usage/opened";
import { AccountModel } from "@/models/account";
import { BusinessModel } from "@/models/business";
import { SupportVisitModel } from "@/models/support-visit";
import { UserModel } from "@/models/user";

/** The signed-in person, as the app sees them: never the password hash or the raw session. */
export type CurrentUser = {
  /** Their membership of this business (one person in one business). */
  id: string;
  /** Their sign-in, the same in every business they work in. */
  accountId: string;
  /** The business they work in: everything they see and change is held to it. */
  businessId: string;
  /**
   * The farm they're working on: the one they chose in the switcher, if it's one of theirs, else
   * their first. Always one of their farms (NO_FARM when they have none). New farm records (a
   * batch, a log) go to it.
   */
  farmId: string;
  /** Looking at every farm of the business at once (owners and finance on every farm). */
  allFarms?: boolean;
  /** They have no farm to work on (a customer; someone whose farms have all closed). */
  noFarm?: boolean;
  /** The farms they work on, with the same role on each. */
  access: FarmAccess;
  name: string;
  email: string;
  role: Role;
  /** They've opened Fowlex from a phone's home screen before (Account.homeScreenAt). */
  onHomeScreen?: boolean;
  /** When they set their photo (My account); null or missing with none. */
  photoAt?: string | null;
  /**
   * Fowlex's support looking as this person (src/lib/admin/impersonate.ts): who, whether they may
   * only read, and when the visit ends.
   */
  visit?: { id: string; byName: string; readOnly: boolean; endsAt: string };
  /** The signed-in device (Security lists it as "this device"). Missing on older sessions. */
  sessionId?: string;
  /**
   * For someone who must use two-step sign-in and hasn't set it up (owners and finance): "grace"
   * while they may still say "Not now" (until `twoStepUntil`), "due" after. Missing otherwise.
   */
  twoStep?: "grace" | "due";
  twoStepUntil?: string | null;
};

/** Reads the session cookie, then checks the membership and its account in the database. Never cached on its own. */
async function lookUpUser(): Promise<CurrentUser | null> {
  const jar = await cookies();
  const claims = await verifySession(jar.get(SESSION_COOKIE)?.value);
  if (!claims) return null;
  await connectDb();
  // The session says who; their business comes from them, so the lookup can't be held to one yet.
  const user = await UserModel.findById(claims.userId, {
    role: 1,
    status: 1,
    sessionVersion: 1,
    businessId: 1,
    accountId: 1,
    allFarms: 1,
    farmIds: 1,
  })
    .setOptions(ALL_BUSINESSES)
    .lean();
  if (!user || user.status !== "active" || user.sessionVersion !== claims.memberVersion) return null;
  if (claims.accountId && claims.accountId !== String(user.accountId)) return null;
  const account = await AccountModel.findById(user.accountId, {
    name: 1,
    email: 1,
    status: 1,
    sessionVersion: 1,
    homeScreenAt: 1,
    photoAt: 1,
    totpEnabledAt: 1,
    twoStepGraceUntil: 1,
  }).lean();
  if (!account || account.status !== "active" || account.sessionVersion !== claims.sessionVersion) return null;
  // A device signed out from the Security page (or "sign out everywhere") holds no session.
  if (!(await deviceOpen(claims.sessionId, String(account._id)))) return null;
  // A support visit holds only while it's on: ended in the console or the banner, or run out.
  const visit = claims.visit
    ? await SupportVisitModel.findOne(
        { _id: claims.visit.id, userId: user._id, endedAt: null, endsAt: { $gt: new Date() } },
        { adminName: 1, write: 1, endsAt: 1 },
      ).lean()
    : null;
  if (claims.visit && !visit) return null;
  // A business Fowlex suspended is closed to its people; Fowlex's support may still look.
  if (!visit) {
    const business = await BusinessModel.findOne({ _id: user.businessId }, { status: 1 })
      .setOptions(ALL_BUSINESSES)
      .lean();
    if (business?.status !== "active") return null;
  }

  const role = user.role as Role;
  // Fowlex's support looking isn't asked to set up the person's two-step.
  const due = visit ? null : await twoStepDue(account, role);
  const access: FarmAccess = { allFarms: !!user.allFarms, farmIds: (user.farmIds ?? []).map(String) };
  const farms = await farmOptions(String(user.businessId));
  const view = resolveFarm({ role, access }, farms, jar.get(FARM_COOKIE)?.value);
  return {
    id: String(user._id),
    accountId: String(account._id),
    businessId: String(user.businessId),
    ...view,
    access,
    name: account.name,
    email: account.email,
    role,
    onHomeScreen: !!account.homeScreenAt,
    photoAt: account.photoAt ? account.photoAt.toISOString() : null,
    ...(claims.sessionId && { sessionId: claims.sessionId }),
    ...(due && { twoStep: due.state, twoStepUntil: due.until ? due.until.toISOString() : null }),
    ...(visit && {
      visit: {
        id: String(visit._id),
        byName: visit.adminName,
        // Read-only unless both the session and the visit allow changes.
        readOnly: claims.visit!.readOnly || !visit.write,
        endsAt: visit.endsAt.toISOString(),
      },
    }),
  };
}

/**
 * Who is signed in, for pages. Checks the token and then the database, so a membership turned off
 * or a password reset ends the session. Reads the request, so call it behind <Suspense>.
 *
 * In production it's private-cached: Next renders each page twice per request, and this makes one
 * lookup serve both, then lets the browser reuse the page for 30 s while moving around (never
 * stored on the server). In development Next's private cache answers from the last request while
 * refreshing in the background, which would show stale roles, so development reads fresh.
 */
export const getCurrentUser: () => Promise<CurrentUser | null> =
  process.env.NODE_ENV === "production" ? privateUser : cache(lookUpUser);

async function privateUser() {
  "use cache: private";
  cacheLife("session");
  return lookUpUser();
}

/**
 * Who is signed in, for API routes: always checked against the database, so a change (a write)
 * never rides on a cached answer. Once per request.
 */
export const getSessionUser = cache(lookUpUser);

/**
 * The signed-in person, or off to sign in, through a route that clears the ended session's cookie
 * first. For pages; API routes answer 401 instead.
 */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/session/expired");
  // The first page of their day notes it (once a day; never a support visit).
  const noting = noteOpened(user);
  if (noting) waitUntil(noting);
  return user;
}
