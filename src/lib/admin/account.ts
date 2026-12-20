import "server-only";

import { logAdminEvent } from "./audit";
import type { AdminUser } from "./context";
import { decryptSecret, encryptSecret, hashRecoveryCode, newRecoveryCodes } from "./secrets";
import { ADMIN_PASSWORD_MIN, staffPasskeys, TOTP_ISSUER } from "./service";
import { base32Decode, matchStep, newTotpSecret, otpauthUri } from "./totp";
import { makeQr, qrPath } from "./qr";
import { HttpError } from "@/lib/auth/guard";
import { hashPassword, verifyPassword } from "@/lib/auth/hash";
import { PASSWORD_MAX } from "@/lib/auth/password";
import { connectDb } from "@/lib/db";
import { PlatformUserModel } from "@/models/platform-user";

/**
 * A member of staff's own account in the console (My account): their name, their password (the
 * current one first, 12 characters or more; every other session ends), their authenticator app
 * beside their passkeys (src/lib/admin/passkeys.ts), and new recovery codes. A forgotten password
 * is never reset by email: a super admin gives a new one-time password from Staff.
 */
const SETUP_MINUTES = 10;

async function me(admin: AdminUser, fields = "") {
  await connectDb();
  const user = await PlatformUserModel.findById(admin.id).select(fields);
  if (!user) throw new HttpError(401, "unauthenticated", "Sign in first.");
  return user;
}

/** Their password again, before a change to how they sign in. */
export async function checkStaffPassword(admin: AdminUser, password: unknown) {
  const user = await me(admin, "+passwordHash");
  if (typeof password !== "string" || !(await verifyPassword(password, user.passwordHash)))
    throw new HttpError(401, "wrong_password", "That isn't your password.", "password");
  return user;
}

export async function renameStaff(admin: AdminUser, name: unknown) {
  const clean = typeof name === "string" ? name.trim().replace(/\s+/g, " ") : "";
  if (clean.length < 2 || clean.length > 80) throw new HttpError(400, "invalid", "Enter your name.", "name");
  await connectDb();
  await PlatformUserModel.updateOne({ _id: admin.id }, { name: clean });
  return { name: clean };
}

/**
 * A new password, after the current one: at least 12 characters and not the same. Every session
 * ends (the version moves on); the caller signs this one in again with the version answered.
 */
export async function changeStaffPassword(admin: AdminUser, { current, next }: { current?: unknown; next?: unknown }) {
  const user = await me(admin, "+passwordHash");
  if (typeof current !== "string" || !(await verifyPassword(current, user.passwordHash)))
    throw new HttpError(401, "wrong_password", "That isn't your current password.", "current");
  if (typeof next !== "string" || next.length < ADMIN_PASSWORD_MIN || next.length > PASSWORD_MAX)
    throw new HttpError(400, "weak_password", `Use a password of at least ${ADMIN_PASSWORD_MIN} characters.`, "next");
  if (await verifyPassword(next, user.passwordHash))
    throw new HttpError(400, "same_password", "That's your password now. Choose a new one.", "next");
  const done = await PlatformUserModel.findByIdAndUpdate(
    admin.id,
    { passwordHash: await hashPassword(next), mustChangePassword: false, $inc: { sessionVersion: 1 } },
    { returnDocument: "after", projection: { sessionVersion: 1 } },
  ).lean();
  await logAdminEvent("password_changed", admin);
  return { sessionVersion: done!.sessionVersion };
}

/** Ten new recovery codes (their password again); the old ones stop working. Shown once. */
export async function newStaffRecoveryCodes(admin: AdminUser, password: unknown) {
  await checkStaffPassword(admin, password);
  const codes = newRecoveryCodes();
  await PlatformUserModel.updateOne({ _id: admin.id }, { recoveryCodeHashes: codes.map(hashRecoveryCode) });
  await logAdminEvent("recovery_codes_made", admin);
  return codes;
}

/** Starts an authenticator app for someone who signs in with passkeys: the secret as a QR code. */
export async function startStaffAuthenticator(admin: AdminUser, now = new Date()) {
  const since = new Date(now.getTime() - SETUP_MINUTES * 60_000);
  const user = await me(admin);
  if (user.totpEnabledAt) throw new HttpError(409, "already_on", "Your authenticator app is set up already.");
  const made = await PlatformUserModel.findOneAndUpdate(
    {
      _id: admin.id,
      totpEnabledAt: null,
      $or: [{ totpSecret: null }, { totpStartedAt: null }, { totpStartedAt: { $lte: since } }],
    },
    { totpSecret: encryptSecret(newTotpSecret()), totpStartedAt: now },
    { returnDocument: "after" },
  ).select("+totpSecret");
  const kept = made ?? (await PlatformUserModel.findById(admin.id).select("+totpSecret"));
  const secret = decryptSecret(kept!.totpSecret!);
  const qr = makeQr(otpauthUri({ secret, account: admin.email, issuer: TOTP_ISSUER }));
  return { secret, qr: { size: qr.size, path: qrPath(qr) } };
}

export async function confirmStaffAuthenticator(admin: AdminUser, code: unknown, now = new Date()) {
  const user = await me(admin, "+totpSecret");
  if (user.totpEnabledAt || !user.totpSecret)
    throw new HttpError(409, "start_again", "Start setting up your authenticator again.");
  const step = matchStep(base32Decode(decryptSecret(user.totpSecret)), code, now);
  if (step === null)
    throw new HttpError(400, "wrong_code", "That code isn't right. Use the one your app shows now.", "code");
  await PlatformUserModel.updateOne(
    { _id: admin.id, totpEnabledAt: null, totpSecret: user.totpSecret },
    { totpEnabledAt: now, totpLastStep: step },
  );
  await logAdminEvent("authenticator_enrolled", admin);
}

/** Removes the authenticator app (their password again), only beside a passkey. */
export async function removeStaffAuthenticator(admin: AdminUser, password: unknown) {
  await checkStaffPassword(admin, password);
  if (!(await staffPasskeys(admin.id)))
    throw new HttpError(
      409,
      "last_method",
      "This is your only way to confirm it's you. Add a passkey first, then you can remove the app.",
    );
  await PlatformUserModel.updateOne(
    { _id: admin.id },
    { totpSecret: null, totpEnabledAt: null, totpStartedAt: null, totpLastStep: -1 },
  );
  await logAdminEvent("authenticator_removed", admin);
}
