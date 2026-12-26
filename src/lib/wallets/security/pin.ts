import "server-only";

import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { hashPassword, verifyPassword } from "@/lib/auth/hash";
import { logEvent } from "@/lib/audit/events";
import { connectDb } from "@/lib/db";
import { WithdrawalPinModel } from "@/models/withdrawal-pin";

import { checkCode, checkPassword } from "./codes";
import { type Device } from "./devices";
import { PIN_LOCK_MINUTES, PIN_TRIES, mayWithdraw, securityOf } from "./settings";

const PIN_RE = /^\d{6}$/;

/** Six digits, not all the same and not a straight run (123456, 654321). */
export function cleanPin(pin: unknown) {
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
export async function savePin(user: CurrentUser, pin: string, device: Device, now: Date) {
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
