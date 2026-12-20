import "server-only";

import { createHash } from "node:crypto";

import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import { Types } from "mongoose";

import { HttpError } from "./guard";
import { verifyPassword } from "./hash";
import type { Role } from "./permissions";
import { LOCK_AFTER, LOCK_MINUTES, logAccountEvent } from "./service";
import { makeQr, qrPath } from "@/lib/admin/qr";
import { cleanRecoveryCode, decryptSecret, encryptSecret, newRecoveryCodes } from "@/lib/admin/secrets";
import { base32Decode, matchStep, newTotpSecret, otpauthUri } from "@/lib/admin/totp";
import { connectDb } from "@/lib/db";
import {
  type Owner,
  PasskeyError,
  passkeysOf,
  passkeyView,
  registerPasskey,
  registrationOptions,
  type RelyingParty,
  removePasskey,
} from "@/lib/webauthn";
import { AccountModel } from "@/models/account";
import { PasskeyModel } from "@/models/passkey";

/**
 * Two-step sign-in for people in the app (the console has its own, src/lib/admin/service.ts).
 *
 * A person may use any mix of: an authenticator app (a six-digit code, the console's TOTP code),
 * passkeys (several, named), and backup codes (ten, each once, kept hashed; made when their first
 * strong method is set up). Two-step is on once they have a strong method: an authenticator or a
 * passkey. Then a password alone opens nothing; a passkey alone does (it proves the device and
 * the person unlocking it).
 *
 * Owners and finance (anyone who can move money) must have it. Someone without it is asked at
 * sign-in, calmly, and may say "Not now" for GRACE_DAYS; after that the app asks until it's done.
 * Losing every method goes through Fowlex's support, who reset it from the console.
 */
export const TWO_STEP_ROLES: readonly Role[] = ["owner", "finance"];
export const GRACE_DAYS = 7;
export const TOTP_ISSUER = "Fowlex";
/** A setup offers the same secret for ten minutes (a reload, a second tab), then a new one. */
const SETUP_MINUTES = 10;

/** The cookie that keeps the two-step prompt away for a day after "Not now". */
export const LATER_COOKIE = "fowlex_two_step_later";

export const requiresTwoStep = (role: Role) => TWO_STEP_ROLES.includes(role);

const owner = (accountId: string | Types.ObjectId): Owner => ({ type: "account", id: accountId });

export const hashBackupCode = (code: string) =>
  createHash("sha256")
    .update(`fowlex-backup:${cleanRecoveryCode(code) ?? code}`)
    .digest("hex");

export type Methods = { authenticator: boolean; passkeys: number; backupCodesLeft: number };

/** What someone signs in with, besides their password. */
export async function methodsOf(accountId: string | Types.ObjectId): Promise<Methods> {
  await connectDb();
  const [account, passkeys] = await Promise.all([
    AccountModel.findById(accountId, { totpEnabledAt: 1, backupCodeHashes: 1 }).select("+backupCodeHashes").lean(),
    PasskeyModel.countDocuments({ ownerType: "account", ownerId: accountId }),
  ]);
  return {
    authenticator: !!account?.totpEnabledAt,
    passkeys,
    backupCodesLeft: account?.backupCodeHashes?.length ?? 0,
  };
}

/** Whether two-step is on: an authenticator or a passkey. */
export const strong = (m: Pick<Methods, "authenticator" | "passkeys">) => m.authenticator || m.passkeys > 0;

export async function hasTwoStep(accountId: string | Types.ObjectId) {
  return strong(await methodsOf(accountId));
}

/**
 * Where someone who must use two-step stands: "grace" while they may still say "Not now" (until
 * `until`, or not yet asked), "due" once that's over. Null for anyone it doesn't apply to.
 */
export async function twoStepDue(
  account: { _id: Types.ObjectId; totpEnabledAt?: Date | null; twoStepGraceUntil?: Date | null },
  role: Role,
  now = new Date(),
): Promise<{ state: "grace" | "due"; until: Date | null } | null> {
  if (!requiresTwoStep(role) || account.totpEnabledAt) return null;
  if (await PasskeyModel.exists({ ownerType: "account", ownerId: account._id })) return null;
  const until = account.twoStepGraceUntil ?? null;
  return { state: until && until <= now ? "due" : "grace", until };
}

/** "Not now": starts the grace period the first time (it never moves after). Says when it ends. */
export async function snoozeTwoStep(accountId: string, now = new Date()) {
  await connectDb();
  const until = new Date(now.getTime() + GRACE_DAYS * 86_400_000);
  await AccountModel.updateOne({ _id: accountId, twoStepGraceUntil: null }, { twoStepGraceUntil: until });
  const account = await AccountModel.findById(accountId, { twoStepGraceUntil: 1 }).lean();
  return account!.twoStepGraceUntil!;
}

/** Ten new backup codes (any left stop working), shown once. */
export async function makeBackupCodes(accountId: string) {
  await connectDb();
  const codes = newRecoveryCodes();
  await AccountModel.updateOne({ _id: accountId }, { backupCodeHashes: codes.map(hashBackupCode) });
  await logAccountEvent("backup_codes_made", new Types.ObjectId(accountId));
  return codes;
}

/** Backup codes for someone who just set up their first strong method, if they have none left. */
async function firstCodes(accountId: string) {
  const { backupCodesLeft } = await methodsOf(accountId);
  return backupCodesLeft ? null : makeBackupCodes(accountId);
}

// --- The authenticator app -------------------------------------------------------------------

/** Starts setting up an authenticator: a secret, as a QR code and as text. */
export async function startAuthenticator(account: { id: string; email: string }, now = new Date()) {
  await connectDb();
  const since = new Date(now.getTime() - SETUP_MINUTES * 60_000);
  const made = await AccountModel.findOneAndUpdate(
    {
      _id: account.id,
      totpEnabledAt: null,
      $or: [{ totpSecret: null }, { totpStartedAt: null }, { totpStartedAt: { $lte: since } }],
    },
    { totpSecret: encryptSecret(newTotpSecret()), totpStartedAt: now },
    { returnDocument: "after" },
  ).select("+totpSecret");
  const kept = made ?? (await AccountModel.findById(account.id).select("+totpSecret"));
  if (!kept?.totpSecret || kept.totpEnabledAt)
    throw new HttpError(409, "already_on", "Your authenticator app is set up already.");
  const secret = decryptSecret(kept.totpSecret);
  const uri = otpauthUri({ secret, account: account.email, issuer: TOTP_ISSUER });
  const qr = makeQr(uri);
  return { secret, uri, qr: { size: qr.size, path: qrPath(qr) } };
}

/** Finishes setting up the authenticator with a code from it. Backup codes if they're the first. */
export async function confirmAuthenticator(accountId: string, code: unknown, now = new Date()) {
  await connectDb();
  const account = await AccountModel.findById(accountId).select("+totpSecret");
  if (!account?.totpSecret || account.totpEnabledAt)
    throw new HttpError(409, "start_again", "Start setting up your authenticator again.");
  const step = matchStep(base32Decode(decryptSecret(account.totpSecret)), code, now);
  if (step === null)
    throw new HttpError(400, "wrong_code", "That code isn't right. Use the one your app shows now.", "code");
  const done = await AccountModel.updateOne(
    { _id: accountId, totpEnabledAt: null, totpSecret: account.totpSecret },
    { totpEnabledAt: now, totpLastStep: step },
  );
  if (done.modifiedCount !== 1) throw new HttpError(409, "start_again", "Start setting up your authenticator again.");
  await logAccountEvent("authenticator_added", account._id);
  return { backupCodes: await firstCodes(accountId) };
}

/** The calm refusal for taking away the last strong method. */
const lastMethod = () =>
  new HttpError(
    409,
    "last_method",
    "This is your only way to confirm it's you. Add a passkey or an authenticator app first, then you can remove this one.",
  );

/** Removes the authenticator, unless it's their last strong method. */
export async function removeAuthenticator(accountId: string) {
  const methods = await methodsOf(accountId);
  if (!methods.authenticator) return;
  if (methods.passkeys === 0) throw lastMethod();
  await AccountModel.updateOne(
    { _id: accountId },
    { totpSecret: null, totpEnabledAt: null, totpStartedAt: null, totpLastStep: -1 },
  );
  await logAccountEvent("authenticator_removed", new Types.ObjectId(accountId));
}

// --- Passkeys --------------------------------------------------------------------------------

export const passkeyOptions = (account: { id: string; email: string; name: string }, rp: RelyingParty) =>
  registrationOptions(owner(account.id), account, rp);

/** Adds a passkey. Backup codes if it's their first strong method. */
export async function addPasskey(accountId: string, response: unknown, name: unknown, rp: RelyingParty) {
  const label = typeof name === "string" && name.trim() ? name : "Passkey";
  try {
    const passkey = await registerPasskey(owner(accountId), response as RegistrationResponseJSON, label, rp);
    await logAccountEvent("passkey_added", new Types.ObjectId(accountId));
    return { passkey: passkeyView(passkey), backupCodes: await firstCodes(accountId) };
  } catch (error) {
    if (error instanceof PasskeyError)
      throw new HttpError(400, "passkey_failed", "That passkey couldn't be added. Try again.");
    throw error;
  }
}

/** Removes a passkey, unless it's their last strong method. */
export async function deletePasskey(accountId: string, id: string) {
  const methods = await methodsOf(accountId);
  if (!methods.authenticator && methods.passkeys <= 1) {
    const theirs = await PasskeyModel.exists({ _id: id, ownerType: "account", ownerId: accountId }).catch(() => null);
    if (theirs) throw lastMethod();
  }
  const removed = await removePasskey(owner(accountId), id);
  if (!removed) throw new HttpError(404, "not_found", "That passkey isn't one of yours.");
  await logAccountEvent("passkey_removed", new Types.ObjectId(accountId));
}

export const passkeyList = async (accountId: string) => (await passkeysOf(owner(accountId))).map(passkeyView);

// --- Signing in ----------------------------------------------------------------------------

/** A wrong second step counts with wrong passwords: five in a row pause signing in. */
async function countWrong(accountId: string, now: Date) {
  const account = await AccountModel.findByIdAndUpdate(
    accountId,
    { $inc: { failedLogins: 1 } },
    { returnDocument: "after", projection: { failedLogins: 1 } },
  ).lean();
  const locked = !!account && account.failedLogins >= LOCK_AFTER;
  if (locked)
    await AccountModel.updateOne(
      { _id: accountId },
      { failedLogins: 0, lockedUntil: new Date(now.getTime() + LOCK_MINUTES * 60_000) },
    );
  await logAccountEvent(locked ? "sign_in_locked" : "sign_in_failed", new Types.ObjectId(accountId));
}

export type SecondStepResult =
  { ok: true } | { ok: false; reason: "wrong" } | { ok: false; reason: "locked"; minutes: number };

/**
 * The second step after a password: a code from their authenticator (good once, for its 30
 * seconds and one either side) or a backup code (spent as it's used). A wrong one counts towards
 * the account's lock.
 */
export async function checkSecondStep(
  accountId: string,
  { code, backupCode }: { code?: unknown; backupCode?: unknown },
  now = new Date(),
): Promise<SecondStepResult> {
  await connectDb();
  const account = await AccountModel.findById(accountId).select("+totpSecret");
  if (!account) return { ok: false, reason: "wrong" };
  if (account.lockedUntil && account.lockedUntil > now)
    return {
      ok: false,
      reason: "locked",
      minutes: Math.max(1, Math.ceil((account.lockedUntil.getTime() - now.getTime()) / 60_000)),
    };

  let right = false;
  if (backupCode !== undefined) {
    const clean = cleanRecoveryCode(backupCode);
    // Taken out in the same write that finds it: two tries at once can't both use it.
    right =
      !!clean &&
      (
        await AccountModel.updateOne(
          { _id: accountId, backupCodeHashes: hashBackupCode(clean) },
          { $pull: { backupCodeHashes: hashBackupCode(clean) } },
        )
      ).modifiedCount === 1;
  } else if (account.totpEnabledAt && account.totpSecret) {
    const step = matchStep(base32Decode(decryptSecret(account.totpSecret)), code, now, account.totpLastStep);
    right =
      step !== null &&
      (await AccountModel.updateOne({ _id: accountId, totpLastStep: { $lt: step } }, { totpLastStep: step }))
        .modifiedCount === 1;
  }
  if (!right) {
    await countWrong(accountId, now);
    return { ok: false, reason: "wrong" };
  }
  await AccountModel.updateOne({ _id: accountId }, { failedLogins: 0, lockedUntil: null });
  return { ok: true };
}

/** Checks the person's password again before a change to how they sign in. */
export async function confirmPassword(accountId: string, password: unknown) {
  await connectDb();
  const account = await AccountModel.findById(accountId).select("+passwordHash");
  if (typeof password !== "string" || !(await verifyPassword(password, account?.passwordHash)))
    throw new HttpError(401, "wrong_password", "That isn't your password.", "password");
}

/**
 * For Fowlex's support, after checking who someone is (they lost their phone and codes): takes
 * their authenticator, passkeys and backup codes away and signs them out everywhere. They sign
 * in with their password and set it up again (owners and finance are asked at once).
 */
export async function resetTwoStep(accountId: string) {
  await connectDb();
  await PasskeyModel.deleteMany({ ownerType: "account", ownerId: accountId });
  await AccountModel.updateOne(
    { _id: accountId },
    {
      totpSecret: null,
      totpEnabledAt: null,
      totpStartedAt: null,
      totpLastStep: -1,
      backupCodeHashes: [],
      // Asked again at once, with a fresh week.
      twoStepGraceUntil: null,
      $inc: { sessionVersion: 1 },
    },
  );
  await logAccountEvent("two_step_reset", new Types.ObjectId(accountId), { by: "nobody" });
}
