import "server-only";

import type { Types } from "mongoose";

import { hashPassword, verifyPassword } from "./hash";
import { membershipsOf } from "./memberships";
import { PASSWORD_MAX, PASSWORD_MIN } from "./password";
import { hashToken, newToken } from "./tokens";
import { type AuditEvent, logEvent } from "@/lib/audit/events";
import { connectDb, withTransaction } from "@/lib/db";
import { passwordChanged, passwordReset } from "@/lib/emails/templates";
import { appOrigin, sendFowlexTemplate, sendTemplate } from "@/lib/emails/send";
import { DeviceSessionModel } from "@/models/device-session";
import { ALL_BUSINESSES, inBusiness } from "@/lib/tenancy/context";
import { type AccountDocument, AccountModel } from "@/models/account";
import { OnboardingModel } from "@/models/onboarding";
import { PasswordResetModel } from "@/models/password-reset";
import { BusinessModel } from "@/models/business";
import { UserModel } from "@/models/user";

/** Five wrong passwords in a row lock the account for fifteen minutes. */
export const LOCK_AFTER = 5;
export const LOCK_MINUTES = 15;
export const RESET_MINUTES = 60;

export type LoginResult =
  | { ok: true; account: AccountDocument; signup?: boolean }
  | { ok: false; reason: "invalid" }
  | { ok: false; reason: "locked"; minutes: number }
  | { ok: false; reason: "disabled" }
  /** Every business they work in was suspended by Fowlex. */
  | { ok: false; reason: "suspended" };

export const normaliseEmail = (email: string) => email.trim().toLowerCase();

/**
 * Logs an event about an account in every business it works in (each business's log shows what
 * happened to its people), as their membership there.
 */
export async function logAccountEvent(
  event: AuditEvent,
  accountId: Types.ObjectId,
  { by }: { by?: "them" | "nobody" } = {},
) {
  const members = await UserModel.find({ accountId }, { businessId: 1, name: 1, email: 1 })
    .setOptions(ALL_BUSINESSES)
    .lean();
  for (const member of members) await inBusiness(member.businessId, () => logEvent(event, member, { by }));
}

/**
 * Checks an account's password, counting a wrong one towards the lock. A wrong email and a wrong
 * password give the same answer (and take the same time), so the form never says which was wrong.
 * "disabled" is only said to someone who knew the password.
 */
export async function checkPassword(email: string, password: string, now = new Date()): Promise<LoginResult> {
  await connectDb();
  const account = await AccountModel.findOne({ email: normaliseEmail(email) }).select("+passwordHash");

  if (account?.lockedUntil && account.lockedUntil > now) {
    await verifyPassword(password, null); // Same work as a real check.
    return {
      ok: false,
      reason: "locked",
      minutes: Math.ceil((account.lockedUntil.getTime() - now.getTime()) / 60_000),
    };
  }

  const matches = await verifyPassword(password, account?.passwordHash);
  if (!account || !matches) {
    if (account) {
      account.failedLogins += 1;
      // A lock pauses signing in; it doesn't end sessions (else anyone could sign a person out).
      const locked = account.failedLogins >= LOCK_AFTER;
      if (locked) {
        account.failedLogins = 0;
        account.lockedUntil = new Date(now.getTime() + LOCK_MINUTES * 60_000);
      }
      await account.save();
      await logAccountEvent(locked ? "sign_in_locked" : "sign_in_failed", account._id);
    }
    return { ok: false, reason: "invalid" };
  }
  if (account.status !== "active") return { ok: false, reason: "disabled" };
  account.failedLogins = 0;
  account.lockedUntil = null;
  await account.save();
  return { ok: true, account };
}

/** Whether every business the account works in (by its active memberships) is suspended by Fowlex. */
async function onlySuspended(accountId: Types.ObjectId) {
  const members = await UserModel.find({ accountId, status: "active" }, { businessId: 1 })
    .setOptions(ALL_BUSINESSES)
    .lean();
  if (!members.length) return false;
  const suspended = await BusinessModel.countDocuments({
    _id: { $in: members.map((m) => m.businessId) },
    status: "suspended",
  }).setOptions(ALL_BUSINESSES);
  return suspended > 0;
}

/**
 * Signs in with an email and password: the account, if the password is right and it works in at
 * least one business ("disabled" when every membership is turned off). Which business to open is
 * the caller's next step (see signInto).
 */
export async function login(email: string, password: string, now = new Date()): Promise<LoginResult> {
  const checked = await checkPassword(email, password, now);
  if (!checked.ok) return checked;
  const { account } = checked;
  if (!(await membershipsOf(account._id)).length) {
    // Someone who signed up and stopped before choosing a plan: back to where they were.
    const signingUp = await OnboardingModel.exists({ accountId: account._id, businessId: null });
    if (!signingUp) return { ok: false, reason: (await onlySuspended(account._id)) ? "suspended" : "disabled" };
    account.lastLoginAt = now;
    await account.save();
    return { ok: true, account, signup: true };
  }
  account.lastLoginAt = now;
  await account.save();
  return checked;
}

/**
 * Emails a reset link if the address belongs to an active account, and does nothing otherwise:
 * the caller always says "if there's an account, we've sent a link". Earlier links stop working.
 */
export async function requestPasswordReset(email: string, origin: string, now = new Date()) {
  await connectDb();
  const account = await AccountModel.findOne({ email: normaliseEmail(email), status: "active" });
  // Someone in no business (every membership turned off) has nothing to sign in to.
  const [first] = account ? await membershipsOf(account._id) : [];
  if (!account || !first) return;
  await logAccountEvent("password_reset_requested", account._id, { by: "nobody" });
  const token = newToken();
  await PasswordResetModel.updateMany({ accountId: account._id, usedAt: null }, { usedAt: now });
  await PasswordResetModel.create({
    accountId: account._id,
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + RESET_MINUTES * 60_000),
  });

  // In the brand of the business they joined first: the one they're likeliest to know us by.
  const link = `${origin}/auth/reset-password?token=${token}`;
  await inBusiness(first.businessId, () =>
    sendTemplate(first.businessId, account.email, passwordReset({ name: account.name, link, minutes: RESET_MINUTES }), {
      origin,
    }),
  );
}

export type ResetResult =
  { ok: true; account: AccountDocument } | { ok: false; reason: "invalid-link" | "weak-password" };

/**
 * Sets a new password from a reset link: once, before it expires. Every session, in every business,
 * ends (the account's session version moves on, and every signed-in device is ended), any lock is
 * lifted, and the person is emailed that it changed.
 */
export async function resetPassword(
  token: string,
  password: string,
  now = new Date(),
  { origin = appOrigin() }: { origin?: string } = {},
): Promise<ResetResult> {
  if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) return { ok: false, reason: "weak-password" };
  await connectDb();
  const passwordHash = await hashPassword(password);

  const result = await withTransaction(async (session) => {
    const reset = await PasswordResetModel.findOneAndUpdate(
      { tokenHash: hashToken(token), usedAt: null, expiresAt: { $gt: now } },
      { usedAt: now },
      { session },
    );
    if (!reset) return { ok: false, reason: "invalid-link" } as const;

    const account = await AccountModel.findOneAndUpdate(
      { _id: reset.accountId, status: "active" },
      { passwordHash, $inc: { sessionVersion: 1 }, failedLogins: 0, lockedUntil: null },
      { session, returnDocument: "after" },
    );
    if (!account) return { ok: false, reason: "invalid-link" } as const;
    return { ok: true, account } as const;
  });
  if (result.ok) {
    await DeviceSessionModel.updateMany({ accountId: result.account._id, endedAt: null }, { endedAt: now });
    await logAccountEvent("password_reset", result.account._id);
    await sendFowlexTemplate(
      result.account.email,
      passwordChanged({ name: result.account.name, link: `${origin}/auth/forgot-password` }),
      { origin },
    );
  }
  return result;
}
