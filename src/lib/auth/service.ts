import "server-only";

import { hashPassword, verifyPassword } from "./hash";
import { PASSWORD_MAX, PASSWORD_MIN } from "./password";
import { hashToken, newToken } from "./tokens";
import { logEvent } from "@/lib/audit/events";
import { connectDb, withTransaction } from "@/lib/db";
import { sendTemplate } from "@/lib/emails/send";
import { passwordReset } from "@/lib/emails/templates";
import { ALL_BUSINESSES, inBusiness } from "@/lib/tenancy/context";
import { PasswordResetModel } from "@/models/password-reset";
import { type UserDocument, UserModel } from "@/models/user";

/** Five wrong passwords in a row lock the account for fifteen minutes. */
export const LOCK_AFTER = 5;
export const LOCK_MINUTES = 15;
export const RESET_MINUTES = 60;

export type LoginResult =
  | { ok: true; user: UserDocument }
  | { ok: false; reason: "invalid" }
  | { ok: false; reason: "locked"; minutes: number }
  | { ok: false; reason: "disabled" };

const normalise = (email: string) => email.trim().toLowerCase();

/**
 * Checks an email and password. A wrong email and a wrong password give the same answer (and take
 * the same time), so the form never says which was wrong. "disabled" is only said to someone who
 * knew the password.
 */
export async function login(email: string, password: string, now = new Date()): Promise<LoginResult> {
  await connectDb();
  // Who it is decides which business: the one lookup made before any business is known.
  const user = await UserModel.findOne({ email: normalise(email) })
    .select("+passwordHash")
    .setOptions(ALL_BUSINESSES);

  if (user?.lockedUntil && user.lockedUntil > now) {
    await verifyPassword(password, null); // Same work as a real check.
    return { ok: false, reason: "locked", minutes: Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60_000) };
  }

  const matches = await verifyPassword(password, user?.passwordHash);
  if (!user || !matches) {
    if (user) {
      user.failedLogins += 1;
      const locked = user.failedLogins >= LOCK_AFTER;
      if (locked) {
        user.failedLogins = 0;
        user.lockedUntil = new Date(now.getTime() + LOCK_MINUTES * 60_000);
      }
      await user.save();
      await logEvent(locked ? "sign_in_locked" : "sign_in_failed", user);
    }
    return { ok: false, reason: "invalid" };
  }
  if (user.status !== "active") return { ok: false, reason: "disabled" };

  user.failedLogins = 0;
  user.lockedUntil = null;
  user.lastLoginAt = now;
  await user.save();
  await logEvent("signed_in", user);
  return { ok: true, user };
}

/**
 * Emails a reset link if the address belongs to an active account, and does nothing otherwise:
 * the caller always says "if there's an account, we've sent a link". Earlier links stop working.
 */
export async function requestPasswordReset(email: string, origin: string, now = new Date()) {
  await connectDb();
  const user = await UserModel.findOne({ email: normalise(email), status: "active" }).setOptions(ALL_BUSINESSES);
  if (!user) return;
  await inBusiness(user.businessId, () => sendResetLink(user, origin, now));
}

async function sendResetLink(user: UserDocument, origin: string, now: Date) {
  await logEvent("password_reset_requested", user, { by: "nobody" });
  const token = newToken();
  await PasswordResetModel.updateMany({ userId: user._id, usedAt: null }, { usedAt: now });
  await PasswordResetModel.create({
    farmId: user.farmId,
    userId: user._id,
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + RESET_MINUTES * 60_000),
  });

  const link = `${origin}/auth/reset-password?token=${token}`;
  await sendTemplate(
    String(user.farmId),
    user.email,
    passwordReset({ name: user.name, link, minutes: RESET_MINUTES }),
    {
      origin,
    },
  );
}

export type ResetResult = { ok: true; user: UserDocument } | { ok: false; reason: "invalid-link" | "weak-password" };

/**
 * Sets a new password from a reset link: once, before it expires. Every other session ends (the
 * session version moves on) and any lock is lifted.
 */
export async function resetPassword(token: string, password: string, now = new Date()): Promise<ResetResult> {
  if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) return { ok: false, reason: "weak-password" };
  await connectDb();
  const passwordHash = await hashPassword(password);

  const result = await withTransaction(async (session) => {
    // The link names the person, and so the business.
    const reset = await PasswordResetModel.findOneAndUpdate(
      { tokenHash: hashToken(token), usedAt: null, expiresAt: { $gt: now } },
      { usedAt: now },
      { session, ...ALL_BUSINESSES },
    );
    if (!reset) return { ok: false, reason: "invalid-link" } as const;

    const user = await UserModel.findOneAndUpdate(
      { _id: reset.userId, businessId: reset.businessId, status: "active" },
      { passwordHash, $inc: { sessionVersion: 1 }, failedLogins: 0, lockedUntil: null },
      { session, returnDocument: "after" },
    );
    if (!user) return { ok: false, reason: "invalid-link" } as const;
    return { ok: true, user } as const;
  });
  if (result.ok) await logEvent("password_reset", result.user);
  return result;
}
