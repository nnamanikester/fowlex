import "server-only";

import type { Types } from "mongoose";
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";

import { getSessionUser } from "./current-user";
import { endDevice, openDevice, type SignInMethod } from "./devices";
import {
  ACCOUNT_COOKIE,
  accountCookie,
  clearedAccountCookie,
  clearedSignupCookie,
  clearedTwoStepCookie,
  SESSION_COOKIE,
  sessionCookie,
  signAccount,
  signSession,
  signSignup,
  signupCookie,
  signTwoStep,
  twoStepCookie,
  TWO_STEP_COOKIE,
  verifyAccount,
  verifySession,
  verifyTwoStep,
} from "./jwt";
import { homeFor, type Role } from "./permissions";
import { logEvent } from "@/lib/audit/events";
import { connectDb } from "@/lib/db";
import { FARM_COOKIE } from "@/lib/farms/view";
import { ALL_BUSINESSES, inBusiness } from "@/lib/tenancy/context";
import { AccountModel } from "@/models/account";
import { BusinessModel } from "@/models/business";
import { UserModel } from "@/models/user";

/** A business someone can open: what the "Choose a business" page and the switcher list. */
export type MembershipChoice = { id: string; businessId: string; businessName: string; role: Role };

/**
 * The businesses an account works in, by its active memberships, oldest first. Who someone is
 * decides their businesses, so this looks across them (by the account, never by a business).
 */
export async function membershipsOf(accountId: Types.ObjectId | string): Promise<MembershipChoice[]> {
  await connectDb();
  const members = await UserModel.find({ accountId, status: "active" }, { businessId: 1, role: 1 })
    .sort({ _id: 1 })
    .setOptions(ALL_BUSINESSES)
    .lean();
  if (!members.length) return [];
  // A business Fowlex suspended (or closed) isn't one to open.
  const businesses = await BusinessModel.find(
    { _id: { $in: members.map((m) => m.businessId) }, status: "active" },
    { name: 1 },
  )
    .setOptions(ALL_BUSINESSES)
    .lean();
  const names = new Map(businesses.map((b) => [String(b._id), b.name]));
  return members
    .filter((m) => names.has(String(m.businessId)))
    .map((m) => ({
      id: String(m._id),
      businessId: String(m.businessId),
      businessName: names.get(String(m.businessId))!,
      role: m.role as Role,
    }));
}

/**
 * The membership `membershipId`, if it is the account's own and both are active: what a session
 * may be made for. Anything else (another person's membership, one turned off) is null.
 */
export async function membershipFor(accountId: Types.ObjectId | string, membershipId: unknown) {
  if (!/^[a-f\d]{24}$/i.test(String(membershipId)) || !/^[a-f\d]{24}$/i.test(String(accountId))) return null;
  await connectDb();
  const [member, account] = await Promise.all([
    UserModel.findOne({ _id: String(membershipId), accountId, status: "active" }).setOptions(ALL_BUSINESSES),
    AccountModel.findOne({ _id: accountId, status: "active" }, { sessionVersion: 1 }).lean(),
  ]);
  if (!member || !account) return null;
  const open = await BusinessModel.exists({ _id: member.businessId, status: "active" }).setOptions(ALL_BUSINESSES);
  return open ? { member, account } : null;
}

/** The account, if it's active and the token's session version is still its own. */
export async function accountFor(claims: { accountId: string; sessionVersion: number } | null) {
  if (!claims || !/^[a-f\d]{24}$/i.test(claims.accountId)) return null;
  await connectDb();
  const account = await AccountModel.findOne({ _id: claims.accountId, status: "active" }).lean();
  return account && account.sessionVersion === claims.sessionVersion ? account : null;
}

/** Signs `member` in: their session cookie, logged as a sign-in in their business. */
/** A membership, as far as starting its session needs. */
type Member = {
  _id: Types.ObjectId;
  accountId: Types.ObjectId;
  businessId: Types.ObjectId | null;
  role: string;
  sessionVersion: number;
  name: string;
  email: string;
};

/** The request's user agent and the device it's signed in as now, if any (outside a request: none). */
async function thisDevice() {
  try {
    const [h, jar] = await Promise.all([headers(), cookies()]);
    const current = await verifySession(jar.get(SESSION_COOKIE)?.value);
    return { userAgent: h.get("user-agent") ?? "", current };
  } catch {
    return { userAgent: "", current: null };
  }
}

export async function startSession(
  response: NextResponse,
  member: Member,
  account: { sessionVersion: number },
  { method = "password" as SignInMethod } = {},
) {
  const role = member.role as Role;
  // A new signed-in device; switching business in this browser signs the old session's out.
  const { userAgent, current } = await thisDevice();
  if (current?.sessionId && current.accountId === String(member.accountId))
    await endDevice(current.accountId, current.sessionId);
  const sessionId = await openDevice({ accountId: member.accountId, userId: member._id }, { userAgent, method });
  const token = await signSession({
    userId: String(member._id),
    accountId: String(member.accountId),
    sessionVersion: account.sessionVersion,
    memberVersion: member.sessionVersion,
    role,
    sessionId,
  });
  response.cookies.set(sessionCookie(token));
  response.cookies.set(clearedAccountCookie);
  response.cookies.set(clearedSignupCookie);
  response.cookies.set(clearedTwoStepCookie);
  // The farm chosen in another business means nothing here.
  response.cookies.set(FARM_COOKIE, "", { path: "/", maxAge: 0 });
  await inBusiness(member.businessId, () => logEvent("signed_in", member));
  return response;
}

/**
 * After a password is proven (signing in, a reset): straight into their business when they have
 * one, or on to choose when they have several. Says where to go next.
 */
export async function signInto(
  account: { _id: Types.ObjectId; sessionVersion: number; name: string },
  { method = "password" as SignInMethod } = {},
) {
  const memberships = await membershipsOf(account._id);
  if (memberships.length === 1) {
    const found = await membershipFor(account._id, memberships[0].id);
    const role = memberships[0].role;
    const response = NextResponse.json({ name: account.name, role, home: homeFor(role) });
    return found ? startSession(response, found.member, found.account, { method }) : response;
  }
  const response = NextResponse.json({ name: account.name, choose: true, home: "/auth/choose" });
  response.cookies.set(
    accountCookie(
      await signAccount({ accountId: String(account._id), sessionVersion: account.sessionVersion, method }),
    ),
  );
  response.cookies.set(clearedTwoStepCookie);
  return response;
}

/**
 * A password proven for someone with two-step on: no session yet, only the ten-minute cookie that
 * lets them give their second step (/auth/two-step), and which steps they have.
 */
export async function askSecondStep(
  account: { _id: Types.ObjectId; sessionVersion: number; name: string },
  methods: { authenticator: boolean; passkeys: number },
) {
  const response = NextResponse.json({
    name: account.name,
    next: "two-step",
    home: "/auth/two-step",
    methods: { code: methods.authenticator, passkey: methods.passkeys > 0 },
  });
  response.cookies.set(
    twoStepCookie(await signTwoStep({ accountId: String(account._id), sessionVersion: account.sessionVersion })),
  );
  return response;
}

/**
 * Someone who signed up and hasn't made their business yet: the sign-up cookie, and back to
 * sign-up where they stopped (no session: there's no business to open).
 */
export async function carryOnSigningUp(account: { _id: Types.ObjectId; sessionVersion: number; name: string }) {
  const response = NextResponse.json({ name: account.name, signup: true, home: "/auth/signup" });
  response.cookies.set(
    signupCookie(await signSignup({ accountId: String(account._id), sessionVersion: account.sessionVersion })),
  );
  return response;
}

/**
 * Who is choosing a business: the account whose password was just checked (the account cookie),
 * or whoever is signed in (switching), with the membership they're in now. Null for anyone else.
 */
export async function choosingAccount(): Promise<{
  accountId: string;
  currentId: string | null;
  method: SignInMethod;
} | null> {
  const claims = await verifyAccount((await cookies()).get(ACCOUNT_COOKIE)?.value);
  const account = await accountFor(claims);
  if (account) return { accountId: String(account._id), currentId: null, method: claims?.method ?? "password" };
  const user = await getSessionUser();
  return user ? { accountId: user.accountId, currentId: user.id, method: "password" } : null;
}

/** Whoever is between their password and their second step (the two-step cookie), if it still holds. */
export async function secondStepAccount() {
  return accountFor(await verifyTwoStep((await cookies()).get(TWO_STEP_COOKIE)?.value));
}
