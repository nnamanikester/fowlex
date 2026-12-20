import "server-only";

import { randomBytes } from "node:crypto";

import { cleanRecoveryCode, decryptSecret, encryptSecret, hashRecoveryCode, newRecoveryCodes } from "./secrets";
import { ADMIN_PENDING_MINUTES, type PendingClaims } from "./session";
import { base32Decode, matchStep, newTotpSecret, otpauthUri } from "./totp";
import { hashPassword, verifyPassword } from "@/lib/auth/hash";
import { PASSWORD_MAX } from "@/lib/auth/password";
import type { Types } from "mongoose";

import { connectDb } from "@/lib/db";
import { PasskeyModel } from "@/models/passkey";
import { type AdminRole, type PlatformUserDocument, PlatformUserModel } from "@/models/platform-user";

/**
 * Five wrong tries in a row (passwords and codes together) lock a platform user out for fifteen
 * minutes. Only a whole sign-in clears the count: a right password alone doesn't, so knowing the
 * password never buys more guesses at the code.
 */
export const ADMIN_LOCK_AFTER = 5;
export const ADMIN_LOCK_MINUTES = 15;
/** Staff passwords are longer than the app's minimum: the console reaches every business. */
export const ADMIN_PASSWORD_MIN = 12;
/** How authenticator apps name the account. */
export const TOTP_ISSUER = "Fowlex Admin";

export const normaliseEmail = (email: string) => email.trim().toLowerCase();

export type Refusal =
  | { ok: false; reason: "invalid" }
  | { ok: false; reason: "locked"; minutes: number }
  | { ok: false; reason: "disabled" }
  /** The step before is no longer good (timed out, turned off, already enrolled): start again. */
  | { ok: false; reason: "start-again" };

const minutesLeft = (until: Date, now: Date) => Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 60_000));
const locked = (user: { lockedUntil?: Date | null }, now: Date) => !!user.lockedUntil && user.lockedUntil > now;

/**
 * Counts a wrong password or code. The fifth in a row locks sign-in for fifteen minutes. A lock
 * pauses signing in; it doesn't end sessions (else anyone could sign staff out by guessing).
 */
async function countFailure(id: unknown, now: Date): Promise<Refusal> {
  const user = await PlatformUserModel.findByIdAndUpdate(
    id,
    { $inc: { failedLogins: 1 } },
    { returnDocument: "after" },
  );
  if (user && user.failedLogins >= ADMIN_LOCK_AFTER) {
    const until = new Date(now.getTime() + ADMIN_LOCK_MINUTES * 60_000);
    await PlatformUserModel.updateOne({ _id: user._id }, { failedLogins: 0, lockedUntil: until });
    return { ok: false, reason: "locked", minutes: ADMIN_LOCK_MINUTES };
  }
  return { ok: false, reason: "invalid" };
}

/** A whole sign-in: the count of wrong tries starts again. */
async function signedIn(id: unknown, now: Date) {
  await PlatformUserModel.updateOne({ _id: id }, { failedLogins: 0, lockedUntil: null, lastLoginAt: now });
}

export type PasswordResult =
  | {
      ok: true;
      user: PlatformUserDocument;
      stage: PendingClaims["stage"];
      /** What they can give next: an authenticator code, a passkey. */
      methods: { code: boolean; passkey: boolean };
    }
  | Refusal;

/** How many passkeys a member of staff has. */
export const staffPasskeys = (adminId: Types.ObjectId | string) =>
  PasskeyModel.countDocuments({ ownerType: "platform", ownerId: adminId });

/**
 * Step one: the email and password. A wrong email and a wrong password get the same answer and take
 * the same time. Right, and the person goes on to their code, or to set up an authenticator if they
 * have none yet (`stage`); never straight in.
 */
export async function checkAdminPassword(email: string, password: string, now = new Date()): Promise<PasswordResult> {
  await connectDb();
  const user = await PlatformUserModel.findOne({ email: normaliseEmail(email) }).select("+passwordHash");
  if (user && locked(user, now)) {
    await verifyPassword(password, null); // Same work as a real check.
    return { ok: false, reason: "locked", minutes: minutesLeft(user.lockedUntil!, now) };
  }
  const matches = await verifyPassword(password, user?.passwordHash);
  if (!user || !matches) return user ? countFailure(user._id, now) : { ok: false, reason: "invalid" };
  if (user.status !== "active") return { ok: false, reason: "disabled" };
  const passkey = (await staffPasskeys(user._id)) > 0;
  const code = !!user.totpEnabledAt;
  return { ok: true, user, stage: code || passkey ? "code" : "enrol", methods: { code, passkey } };
}

/** The person a pending token is for, if it still holds: active, same session version, not locked. */
export async function pendingUser(pending: PendingClaims, fields?: string) {
  await connectDb();
  const query = PlatformUserModel.findById(pending.adminId);
  const user = await (fields ? query.select(fields) : query);
  if (!user || user.status !== "active" || user.sessionVersion !== pending.sessionVersion) return null;
  return user;
}

export type CodeResult = { ok: true; user: PlatformUserDocument; recoveryCodesLeft: number | null } | Refusal;

/**
 * Step two: a code from their authenticator, or one of their recovery codes. A code is good for its
 * 30 seconds and one step either side, once: the step it was for is kept, and that code (or an
 * older one) is refused after. A recovery code works once, then is gone.
 */
export async function checkAdminCode(
  pending: PendingClaims,
  { code, recoveryCode }: { code?: unknown; recoveryCode?: unknown },
  now = new Date(),
): Promise<CodeResult> {
  const user = await pendingUser(pending, "+totpSecret +recoveryCodeHashes");
  if (!user || pending.stage !== "code") return { ok: false, reason: "start-again" };
  // No second step in use any more (reset since the password): start again, to set one up.
  if (!user.totpEnabledAt && !(await staffPasskeys(user._id))) return { ok: false, reason: "start-again" };
  if (locked(user, now)) return { ok: false, reason: "locked", minutes: minutesLeft(user.lockedUntil!, now) };

  if (recoveryCode !== undefined) {
    const clean = cleanRecoveryCode(recoveryCode);
    const hash = clean && hashRecoveryCode(clean);
    // Taken out in the same write that finds it: two tries at once can't both use it.
    const used =
      hash &&
      (await PlatformUserModel.findOneAndUpdate(
        { _id: user._id, recoveryCodeHashes: hash },
        { $pull: { recoveryCodeHashes: hash } },
        { returnDocument: "after", projection: { recoveryCodeHashes: 1 } },
      ));
    if (!used) return countFailure(user._id, now);
    await signedIn(user._id, now);
    return { ok: true, user, recoveryCodesLeft: used.recoveryCodeHashes.length };
  }

  // Someone with only passkeys has no code to give.
  if (!user.totpEnabledAt || !user.totpSecret) return countFailure(user._id, now);
  const step = matchStep(base32Decode(decryptSecret(user.totpSecret)), code, now, user.totpLastStep);
  // The step is kept in the same write that checks it's new: the same code sent twice at once works once.
  const fresh =
    step !== null &&
    (await PlatformUserModel.updateOne({ _id: user._id, totpLastStep: { $lt: step } }, { totpLastStep: step }))
      .modifiedCount === 1;
  if (!fresh) return countFailure(user._id, now);
  await signedIn(user._id, now);
  return { ok: true, user, recoveryCodesLeft: null };
}

/**
 * A signed-in staff member's authenticator code again, for a change that needs it (Fowlex's own
 * withdrawal): right, unused and newer than the last one accepted (kept, so it can't be used again).
 */
export async function confirmWithAuthenticator(adminId: string, code: unknown, now = new Date()) {
  await connectDb();
  const user = await PlatformUserModel.findById(adminId).select("+totpSecret");
  if (!user?.totpEnabledAt || !user.totpSecret) return false;
  const step = matchStep(base32Decode(decryptSecret(user.totpSecret)), code, now, user.totpLastStep);
  return (
    step !== null &&
    (await PlatformUserModel.updateOne({ _id: user._id, totpLastStep: { $lt: step } }, { totpLastStep: step }))
      .modifiedCount === 1
  );
}

export type Enrolment = { secret: string; uri: string; email: string; mustChangePassword: boolean };

/**
 * Setting up an authenticator, for someone who has given their password but has none yet (new, or
 * reset by a super admin): a new secret, kept encrypted until a code from it proves the app has it.
 */
export async function startEnrolment(pending: PendingClaims, now = new Date()): Promise<Enrolment | Refusal> {
  const user = await pendingUser(pending);
  if (!user || pending.stage !== "enrol" || user.totpEnabledAt) return { ok: false, reason: "start-again" };
  if (locked(user, now)) return { ok: false, reason: "locked", minutes: minutesLeft(user.lockedUntil!, now) };
  // One secret per sitting: a second start within the ten minutes (a reload, two tabs, a double
  // tap) gets the same one, so the app the person scanned always matches what's kept.
  const since = new Date(now.getTime() - ADMIN_PENDING_MINUTES * 60_000);
  const made = await PlatformUserModel.findOneAndUpdate(
    {
      _id: user._id,
      totpEnabledAt: null,
      $or: [{ totpSecret: null }, { totpStartedAt: null }, { totpStartedAt: { $lte: since } }],
    },
    { totpSecret: encryptSecret(newTotpSecret()), totpStartedAt: now },
    { returnDocument: "after" },
  ).select("+totpSecret");
  const kept = made ?? (await PlatformUserModel.findById(user._id).select("+totpSecret"));
  if (!kept?.totpSecret) return { ok: false, reason: "start-again" };
  const secret = decryptSecret(kept.totpSecret);
  return {
    secret,
    uri: otpauthUri({ secret, account: user.email, issuer: TOTP_ISSUER }),
    email: user.email,
    mustChangePassword: user.mustChangePassword,
  };
}

export type EnrolResult =
  | { ok: true; user: PlatformUserDocument; recoveryCodes: string[] }
  | Refusal
  | { ok: false; reason: "weak-password" }
  | { ok: false; reason: "same-password" };

/**
 * Finishing: a code from the new authenticator (and, after a one-time password, the person's own
 * new password). The authenticator is then in use, ten recovery codes are made and shown once,
 * and the person is signed in.
 */
export async function confirmEnrolment(
  pending: PendingClaims,
  { code, password }: { code?: unknown; password?: unknown },
  now = new Date(),
): Promise<EnrolResult> {
  const user = await pendingUser(pending, "+totpSecret +passwordHash");
  if (!user || pending.stage !== "enrol" || user.totpEnabledAt || !user.totpSecret)
    return { ok: false, reason: "start-again" };
  if (locked(user, now)) return { ok: false, reason: "locked", minutes: minutesLeft(user.lockedUntil!, now) };

  let passwordHash: string | undefined;
  if (user.mustChangePassword) {
    if (typeof password !== "string" || password.length < ADMIN_PASSWORD_MIN || password.length > PASSWORD_MAX)
      return { ok: false, reason: "weak-password" };
    if (await verifyPassword(password, user.passwordHash)) return { ok: false, reason: "same-password" };
    passwordHash = await hashPassword(password);
  }

  const step = matchStep(base32Decode(decryptSecret(user.totpSecret)), code, now);
  if (step === null) return countFailure(user._id, now);

  const recoveryCodes = newRecoveryCodes();
  const done = await PlatformUserModel.findOneAndUpdate(
    // The secret checked is the one kept: a second enrolment started meanwhile wins, and this fails.
    { _id: user._id, totpEnabledAt: null, totpSecret: user.totpSecret },
    {
      totpEnabledAt: now,
      totpLastStep: step,
      recoveryCodeHashes: recoveryCodes.map(hashRecoveryCode),
      ...(passwordHash && { passwordHash, mustChangePassword: false }),
      failedLogins: 0,
      lockedUntil: null,
      lastLoginAt: now,
    },
    { returnDocument: "after" },
  );
  if (!done) return { ok: false, reason: "start-again" };
  return { ok: true, user: done, recoveryCodes };
}

/** A one-time password: 16 random characters, shown once, changed at first sign-in. */
export const oneTimePassword = () => randomBytes(12).toString("base64url");

/**
 * A new member of Fowlex's staff, with a one-time password. They set their own password and their
 * authenticator the first time they sign in. Refused if the email is taken.
 */
export async function createPlatformUser({ email, name, role }: { email: string; name: string; role: AdminRole }) {
  await connectDb();
  const clean = normaliseEmail(email);
  if (await PlatformUserModel.exists({ email: clean })) return { ok: false as const, reason: "taken" as const };
  const password = oneTimePassword();
  const user = await PlatformUserModel.create({
    email: clean,
    name: name.trim(),
    role,
    passwordHash: await hashPassword(password),
    mustChangePassword: true,
  });
  return { ok: true as const, user, password };
}

/**
 * A new one-time password for a member who has lost theirs (`yarn admin:reset-password`): every
 * session ends, any lock is lifted, and their authenticator and recovery codes go too, so the next
 * sign-in is a first one: the one-time password, a new authenticator, and a password of their own.
 * (Only setting up an authenticator asks for a new password; keeping the old one would leave the
 * one-time password in use.)
 */
export async function resetPlatformPassword(email: string) {
  await connectDb();
  const password = oneTimePassword();
  const user = await PlatformUserModel.findOneAndUpdate(
    { email: normaliseEmail(email) },
    {
      $set: {
        passwordHash: await hashPassword(password),
        mustChangePassword: true,
        failedLogins: 0,
        lockedUntil: null,
        totpSecret: null,
        totpEnabledAt: null,
        totpStartedAt: null,
        totpLastStep: -1,
        recoveryCodeHashes: [],
      },
      $inc: { sessionVersion: 1 },
    },
    { returnDocument: "after" },
  );
  if (!user) return { ok: false as const, reason: "not_found" as const };
  // Passkeys go too: the next sign-in sets up a second step afresh.
  await PasskeyModel.deleteMany({ ownerType: "platform", ownerId: user._id });
  return { ok: true as const, user, password };
}

/**
 * A passkey signed in or answered the second step for this member of staff: counted as a whole
 * sign-in (the wrong-try count starts again), unless they're turned off or locked out.
 */
export async function passkeySignedIn(adminId: unknown, now = new Date()): Promise<CodeResult> {
  await connectDb();
  const user = await PlatformUserModel.findById(adminId);
  if (!user || user.status !== "active") return { ok: false, reason: "disabled" };
  if (locked(user, now)) return { ok: false, reason: "locked", minutes: minutesLeft(user.lockedUntil!, now) };
  await signedIn(user._id, now);
  return { ok: true, user, recoveryCodesLeft: null };
}

/** A wrong passkey for someone between their password and second step counts like a wrong code. */
export const passkeyFailed = (adminId: unknown, now = new Date()) => countFailure(adminId, now);

/**
 * Finishing a first sign-in with a passkey instead of an authenticator app (and, after a one-time
 * password, their own new password): ten recovery codes, shown once.
 */
export async function enrolWithPasskey(
  pending: PendingClaims,
  { password }: { password?: unknown },
  addPasskey: () => Promise<unknown>,
  now = new Date(),
): Promise<EnrolResult> {
  const user = await pendingUser(pending, "+passwordHash");
  if (!user || pending.stage !== "enrol" || user.totpEnabledAt) return { ok: false, reason: "start-again" };
  if (locked(user, now)) return { ok: false, reason: "locked", minutes: minutesLeft(user.lockedUntil!, now) };
  let passwordHash: string | undefined;
  if (user.mustChangePassword) {
    if (typeof password !== "string" || password.length < ADMIN_PASSWORD_MIN || password.length > PASSWORD_MAX)
      return { ok: false, reason: "weak-password" };
    if (await verifyPassword(password, user.passwordHash)) return { ok: false, reason: "same-password" };
    passwordHash = await hashPassword(password);
  }
  try {
    await addPasskey();
  } catch {
    return countFailure(user._id, now);
  }
  const recoveryCodes = newRecoveryCodes();
  const done = await PlatformUserModel.findOneAndUpdate(
    { _id: user._id },
    {
      recoveryCodeHashes: recoveryCodes.map(hashRecoveryCode),
      ...(passwordHash && { passwordHash, mustChangePassword: false }),
      failedLogins: 0,
      lockedUntil: null,
      lastLoginAt: now,
    },
    { returnDocument: "after" },
  );
  return { ok: true, user: done!, recoveryCodes };
}
