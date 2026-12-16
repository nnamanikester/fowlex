import "server-only";

import { createHash, randomInt } from "node:crypto";

import type { ClientSession } from "mongoose";

import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { hashPassword, verifyPassword } from "@/lib/auth/hash";
import { can } from "@/lib/auth/permissions";
import { hashToken } from "@/lib/auth/tokens";
import { logEvent } from "@/lib/audit/events";
import { connectDb } from "@/lib/db";
import type { Built } from "@/lib/emails/templates";
import { verificationCode, withdrawalBankChanged } from "@/lib/emails/templates";
import { appOrigin, sendTemplate } from "@/lib/emails/send";
import { createRecipient, resolveAccount } from "@/lib/paystack/banks";
import { inBusiness } from "@/lib/tenancy/context";
import { AccountModel } from "@/models/account";
import { BusinessModel } from "@/models/business";
import { requireConfirmedEmail } from "@/lib/onboarding/email";
import { UserModel } from "@/models/user";
import { type CodePurpose, CODE_PURPOSES, VerificationCodeModel } from "@/models/verification-code";
import { type WalletSecurityDoc, WalletSecurityModel } from "@/models/wallet-security";
import { WithdrawalPinModel } from "@/models/withdrawal-pin";

/**
 * What guards money leaving a business's wallet (withdrawals: src/lib/wallets/withdrawals.ts):
 *
 * - Who: owners (`wallet.withdraw`), and finance only when an owner allows it.
 * - Proof: the person's withdrawal PIN (six digits, hashed like a password, locked 30 minutes after
 *   five wrong tries) and a two-step code. Changing the bank account, the PIN or who may withdraw
 *   takes their password and a two-step code instead.
 * - The two-step code: six digits by email today (the business app has no authenticator for
 *   business people), hashed, single use, for 10 minutes, five tries, at most one every 30 seconds
 *   and five an hour. `secondStep` is the seam: an authenticator (TOTP, as the console uses) can
 *   take its place for people who set one up.
 * - Where to: one verified bank account per business. Adding or changing it emails every owner and
 *   blocks withdrawals for 48 hours.
 * - Owners hear of everything through `notifyOwners`: email today; SMS has a seam there for when
 *   Fowlex chooses a provider (there's none in the app yet).
 */

export const CODE_MINUTES = 10;
export const CODE_TRIES = 5;
export const CODES_PER_HOUR = 5;
export const CODE_GAP_SECONDS = 30;
export const PIN_TRIES = 5;
export const PIN_LOCK_MINUTES = 30;
/** After the bank account is added or changed, nothing is withdrawn for this long. */
export const BANK_WAIT_HOURS = 48;

// ——— Devices ———

/** Where a request came from: a hash of the browser (the device), and the address, kept for the record. */
export type Device = { fingerprint: string; ip: string; userAgent: string };

export function deviceOf(request: Request): Device {
  const userAgent = (request.headers.get("user-agent") ?? "").slice(0, 300);
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "";
  return {
    fingerprint: createHash("sha256").update(`device:${userAgent}`).digest("hex").slice(0, 32),
    ip: ip.slice(0, 64),
    userAgent,
  };
}

// ——— Telling the owners ———

/** A way to reach someone. Email today; SMS joins here once Fowlex has an SMS provider. */
type Channel = (to: { businessId: string; email: string; name: string }, built: Built) => Promise<void>;

const email: Channel = (to, built) => sendTemplate(to.businessId, to.email, built);

/** The channels every owner notice goes out on, in order. (No SMS provider yet: email only.) */
export const CHANNELS: Channel[] = [email];

/** The business's active owners: who hears of every withdrawal and bank change. */
export async function ownersOf(businessId: unknown) {
  await connectDb();
  return inBusiness(businessId, () =>
    UserModel.find({ role: "owner", status: "active" }, { name: 1, email: 1, accountId: 1 }).lean(),
  );
}

/**
 * Tells every owner of the business (`build` makes each one's message), on every channel. Never
 * throws: a notice that can't be sent is logged, and the money it's about still moves.
 */
export async function notifyOwners(businessId: unknown, build: (owner: { name: string }) => Built) {
  const owners = await ownersOf(businessId);
  for (const owner of owners)
    for (const channel of CHANNELS)
      try {
        await channel({ businessId: String(businessId), email: owner.email, name: owner.name }, build(owner));
      } catch (error) {
        console.error("[wallet] telling the owners", error);
      }
}

// ——— The business's guard ———

export type SecurityState = {
  bank: WalletSecurityDoc["bank"];
  bankChangedAt: Date | null;
  financeMayWithdraw: boolean;
  approvalAboveKobo: number | null;
  frozen: WalletSecurityDoc["frozen"];
};

/** The business's wallet guard, with its defaults when it was never saved. */
export async function securityOf(businessId: unknown, session?: ClientSession): Promise<SecurityState> {
  await connectDb();
  const doc = await WalletSecurityModel.findOne({ businessId: String(businessId) })
    .session(session ?? null)
    .lean<WalletSecurityDoc>();
  return {
    bank: doc?.bank ?? null,
    bankChangedAt: doc?.bankChangedAt ?? null,
    financeMayWithdraw: doc?.financeMayWithdraw ?? false,
    approvalAboveKobo: doc?.approvalAboveKobo ?? null,
    frozen: doc?.frozen ?? null,
  };
}

/** Whether this person may take money out: owners, and finance when an owner allowed it. */
export const mayWithdraw = (user: Pick<CurrentUser, "role">, security: Pick<SecurityState, "financeMayWithdraw">) =>
  can(user.role, "wallet.withdraw") || (user.role === "finance" && security.financeMayWithdraw);

/** When withdrawals may start after the bank account changed; null when they may now. */
export function bankReadyAt(security: Pick<SecurityState, "bankChangedAt">, now = new Date()) {
  if (!security.bankChangedAt) return null;
  const ready = new Date(security.bankChangedAt.getTime() + BANK_WAIT_HOURS * 3_600_000);
  return ready > now ? ready : null;
}

const ownerOnly = (user: CurrentUser) => {
  if (user.role !== "owner") throw new HttpError(403, "forbidden", "Only an owner can change this.");
};

// ——— Proof: the password, the two-step code and the PIN ———

/** The person's own password, checked again before a change to how money leaves. */
export async function checkPassword(user: CurrentUser, password: unknown) {
  await connectDb();
  const account = await AccountModel.findById(user.accountId).select("+passwordHash");
  if (typeof password !== "string" || !password || !(await verifyPassword(password, account?.passwordHash)))
    throw new HttpError(400, "wrong_password", "That isn't your password.", "password");
}

const codeHash = (userId: string, purpose: string, code: string) => hashToken(`${userId}:${purpose}:${code}`);

const purposeOf = (purpose: unknown): CodePurpose => {
  if (!CODE_PURPOSES.includes(purpose as CodePurpose))
    throw new HttpError(400, "invalid", "That isn't something a code is for.", "purpose");
  return purpose as CodePurpose;
};

/**
 * Emails the person a new two-step code for `purpose` (earlier ones for it stop working). At most
 * one every 30 seconds and five an hour: a 429 otherwise.
 */
export async function sendCode(user: CurrentUser, purposeInput: unknown, now = new Date()) {
  const purpose = purposeOf(purposeInput);
  await connectDb();
  const lastHour = await VerificationCodeModel.find(
    { userId: user.id, createdAt: { $gt: new Date(now.getTime() - 3_600_000) } },
    { createdAt: 1 },
  )
    .sort({ createdAt: -1 })
    .lean<{ createdAt: Date }[]>();
  if (lastHour.length >= CODES_PER_HOUR)
    throw new HttpError(429, "too_many_codes", "That's a lot of codes. Wait an hour, then ask again.");
  if (lastHour[0] && now.getTime() - lastHour[0].createdAt.getTime() < CODE_GAP_SECONDS * 1000)
    throw new HttpError(429, "too_soon", "A code is on its way. Wait half a minute before asking again.");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await VerificationCodeModel.updateMany({ userId: user.id, purpose, usedAt: null }, { $set: { usedAt: now } });
  await VerificationCodeModel.create({
    userId: user.id,
    purpose,
    codeHash: codeHash(user.id, purpose, code),
    expiresAt: new Date(now.getTime() + CODE_MINUTES * 60_000),
    createdAt: now,
  });
  await sendTemplate(
    user.businessId,
    user.email,
    verificationCode({ name: user.name, code, purpose, minutes: CODE_MINUTES }),
    {
      origin: appOrigin(),
    },
  );
  return { sentTo: maskEmail(user.email), minutes: CODE_MINUTES };
}

/** "a•••@farm.ng": enough to know where to look. */
export const maskEmail = (address: string) => address.replace(/^(.)[^@]*(@.*)$/, "$1•••$2");

const wrongCode = (message = "That code isn't right. Check the email and try again.") =>
  new HttpError(400, "wrong_code", message, "code");

/**
 * Checks and spends the person's two-step code for `purpose`. `usedFor` names the request: the
 * same request sent again (a double tap) passes with the code it already spent; any other is refused.
 */
export async function checkCode(
  user: CurrentUser,
  purposeInput: unknown,
  input: unknown,
  { usedFor, now = new Date() }: { usedFor?: string; now?: Date } = {},
) {
  const purpose = purposeOf(purposeInput);
  const code = typeof input === "string" ? input.replace(/\s/g, "") : "";
  if (!/^\d{6}$/.test(code)) throw wrongCode("Enter the six-digit code from the email.");
  await connectDb();
  const hash = codeHash(user.id, purpose, code);
  // The same request again (a double tap, even at the same moment) with the code it spent.
  const spentOnThis = async () =>
    !!usedFor && !!(await VerificationCodeModel.exists({ userId: user.id, purpose, usedFor, codeHash: hash }));
  if (await spentOnThis()) return;
  const live = await VerificationCodeModel.findOne({
    userId: user.id,
    purpose,
    usedAt: null,
    expiresAt: { $gt: now },
  }).sort({ createdAt: -1 });
  if (!live) {
    if (await spentOnThis()) return;
    throw wrongCode("That code has run out or was used. Ask for a new one.");
  }
  if (live.codeHash !== hash) {
    const tries = live.tries + 1;
    await VerificationCodeModel.updateOne(
      { _id: live._id },
      { $set: { tries, ...(tries >= CODE_TRIES && { usedAt: now }) } },
    );
    throw wrongCode(tries >= CODE_TRIES ? "Too many wrong codes. Ask for a new one." : undefined);
  }
  const spent = await VerificationCodeModel.updateOne(
    { _id: live._id, usedAt: null },
    { $set: { usedAt: now, usedFor: usedFor ?? null } },
  );
  if (!spent.modifiedCount && !(await spentOnThis())) throw wrongCode("That code was just used. Ask for a new one.");
}

/**
 * The second step, behind one seam: today an emailed code; an authenticator app (TOTP) can be
 * offered here for business people the way the console has one, without changing its callers.
 */
export const secondStep = { send: sendCode, check: checkCode };

const PIN_RE = /^\d{6}$/;

/** Six digits, not all the same and not a straight run (123456, 654321). */
function cleanPin(pin: unknown) {
  const value = typeof pin === "string" ? pin.trim() : "";
  if (!PIN_RE.test(value)) throw new HttpError(400, "invalid_pin", "A PIN is six digits.", "pin");
  const steps = new Set([...value].slice(1).map((d, i) => Number(d) - Number(value[i])));
  if (steps.size === 1 && [0, 1, -1].includes([...steps][0]))
    throw new HttpError(400, "weak_pin", "That PIN is too easy to guess. Choose six digits with no pattern.", "pin");
  return value;
}

/**
 * Sets (or resets) the person's withdrawal PIN: someone who may withdraw, with their password and a
 * two-step code. A reset also lifts a lock. Logged in the business's log as an event.
 */
export async function setPin(user: CurrentUser, input: Record<string, unknown>, device: Device, now = new Date()) {
  const security = await securityOf(user.businessId);
  if (!mayWithdraw(user, security)) throw new HttpError(403, "forbidden", "Your role can't withdraw.");
  const pin = cleanPin(input.pin);
  await checkPassword(user, input.password);
  await checkCode(user, "pin", input.code, { now });
  return savePin(user, pin, device, now);
}

/** Keeps the person's PIN (hashed, like a password), and logs it. */
async function savePin(user: CurrentUser, pin: string, device: Device, now: Date) {
  const pinHash = await hashPassword(pin);
  await WithdrawalPinModel.updateOne(
    { businessId: user.businessId, userId: user.id },
    {
      $set: { pinHash, failedTries: 0, lockedUntil: null, setAt: now },
      $addToSet: { devices: device.fingerprint },
    },
    { upsert: true },
  );
  await logEvent("withdrawal_pin_set", {
    id: user.id,
    businessId: user.businessId,
    name: user.name,
    email: user.email,
  });
  return { pinSet: true };
}

/** The person's PIN record (without the hash), or null before they set one. */
export const pinOf = (user: Pick<CurrentUser, "id" | "businessId">) =>
  WithdrawalPinModel.findOne({ businessId: user.businessId, userId: user.id }).lean();

/**
 * Checks the person's withdrawal PIN. Five wrong in a row lock it for 30 minutes (told to them, and
 * logged); a right one clears the count.
 */
export async function checkPin(user: CurrentUser, input: unknown, now = new Date()) {
  await connectDb();
  const record = await WithdrawalPinModel.findOne({ businessId: user.businessId, userId: user.id }).select("+pinHash");
  if (!record) throw new HttpError(409, "no_pin", "Set your withdrawal PIN first.", "pin");
  if (record.lockedUntil && record.lockedUntil > now) {
    const minutes = Math.ceil((record.lockedUntil.getTime() - now.getTime()) / 60_000);
    throw new HttpError(
      429,
      "pin_locked",
      `Too many wrong PINs. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}, or reset your PIN.`,
      "pin",
    );
  }
  const pin = typeof input === "string" ? input.trim() : "";
  if (PIN_RE.test(pin) && (await verifyPassword(pin, record.pinHash))) {
    if (record.failedTries) await WithdrawalPinModel.updateOne({ _id: record._id }, { $set: { failedTries: 0 } });
    return record;
  }
  const tries = record.failedTries + 1;
  const locked = tries >= PIN_TRIES;
  await WithdrawalPinModel.updateOne(
    { _id: record._id },
    {
      $set: locked
        ? { failedTries: 0, lockedUntil: new Date(now.getTime() + PIN_LOCK_MINUTES * 60_000) }
        : { failedTries: tries },
    },
  );
  if (locked) {
    await logEvent(
      "withdrawal_pin_locked",
      { id: user.id, businessId: user.businessId, name: user.name, email: user.email },
      { by: "nobody" },
    );
    throw new HttpError(
      429,
      "pin_locked",
      `Too many wrong PINs: it's locked for ${PIN_LOCK_MINUTES} minutes. Reset it with your password and a code.`,
      "pin",
    );
  }
  const left = PIN_TRIES - tries;
  throw new HttpError(
    400,
    "wrong_pin",
    `That PIN isn't right. ${left} more ${left === 1 ? "try" : "tries"} before it locks.`,
    "pin",
  );
}

// ——— The bank account and who may withdraw ———

/** "GTBank ••••6789 (ADA OBI)". */
export const accountLabel = (bank: { bankName?: string | null; accountNumber: string; accountName: string }) =>
  `${bank.bankName || "the bank"} ••••${bank.accountNumber.slice(-4)} (${bank.accountName})`;

/**
 * Adds or changes the business's bank account for withdrawals: an owner, with their password and a
 * two-step code. The account is checked with the bank (the bank's name for it is kept) and made a
 * Paystack transfer recipient; every owner is told, and nothing is withdrawn for 48 hours.
 */
export async function setBank(user: CurrentUser, input: Record<string, unknown>, now = new Date()) {
  ownerOnly(user);
  await checkPassword(user, input.password);
  await checkCode(user, "bank", input.code, { now });
  return saveBank(user, input, now);
}

/**
 * The first bank account and withdrawal PIN, while a business that just signed up is being set up
 * (6.4): no password and code again (they made the password minutes ago and confirmed the email),
 * but only then, only with the email confirmed, and only once: neither is set yet. Changing either
 * afterwards takes the password and a code, as always.
 */
async function firstTime(user: CurrentUser) {
  await connectDb();
  const business = await BusinessModel.findOne({ _id: user.businessId }, { setupDoneAt: 1 }).lean();
  if (business?.setupDoneAt !== null)
    throw new HttpError(403, "forbidden", "Change this from the wallet, with your password and a code.");
  await requireConfirmedEmail(user.accountId, "take payments online");
}

export async function setFirstBank(user: CurrentUser, input: Record<string, unknown>, now = new Date()) {
  ownerOnly(user);
  await firstTime(user);
  if ((await securityOf(user.businessId)).bank)
    throw new HttpError(409, "bank_set", "Your bank account is set. Change it from the wallet.", "accountNumber");
  return saveBank(user, input, now);
}

export async function setFirstPin(user: CurrentUser, input: Record<string, unknown>, device: Device, now = new Date()) {
  if (!mayWithdraw(user, await securityOf(user.businessId)))
    throw new HttpError(403, "forbidden", "Your role can't withdraw.");
  await firstTime(user);
  const pin = cleanPin(input.pin);
  if (await pinOf(user)) throw new HttpError(409, "pin_set", "Your PIN is set. Change it from the wallet.", "pin");
  return savePin(user, pin, device, now);
}

/** Checks the account with the bank, makes it a Paystack recipient, keeps it, and tells every owner. */
async function saveBank(user: CurrentUser, input: Record<string, unknown>, now: Date) {
  const account = await resolveAccount(input.accountNumber, input.bankCode);
  const recipientCode = await createRecipient(account);
  const bank = { ...account, recipientCode, verifiedAt: now, setByName: user.name };
  await WalletSecurityModel.updateOne(
    { businessId: user.businessId },
    { $set: { bank, bankChangedAt: now } },
    { upsert: true },
  );
  await notifyOwners(user.businessId, (owner) =>
    withdrawalBankChanged({
      name: owner.name,
      by: user.name,
      account: accountLabel(bank),
      hours: BANK_WAIT_HOURS,
      link: `${appOrigin()}/wallet`,
    }),
  );
  return bank;
}

/**
 * Changes who may withdraw and above what a second owner must approve: an owner, with their
 * password and a two-step code. `approvalAboveKobo` null (or left empty) turns the second owner off.
 */
export async function saveWalletSecurity(user: CurrentUser, input: Record<string, unknown>, now = new Date()) {
  ownerOnly(user);
  const above = input.approvalAboveKobo ?? null;
  if (above !== null && !(typeof above === "number" && Number.isSafeInteger(above) && above >= 0))
    throw new HttpError(400, "invalid_amount", "Enter an amount, or leave it empty.", "approvalAboveKobo");
  if (typeof input.financeMayWithdraw !== "boolean")
    throw new HttpError(400, "invalid", "Say whether finance may withdraw.", "financeMayWithdraw");
  await checkPassword(user, input.password);
  await checkCode(user, "settings", input.code, { now });
  await WalletSecurityModel.updateOne(
    { businessId: user.businessId },
    { $set: { financeMayWithdraw: input.financeMayWithdraw, approvalAboveKobo: above } },
    { upsert: true },
  );
  return { financeMayWithdraw: input.financeMayWithdraw, approvalAboveKobo: above as number | null };
}
