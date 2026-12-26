import "server-only";

import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { withdrawalBankChanged } from "@/lib/emails/templates";
import { appOrigin } from "@/lib/emails/send";
import { createRecipient, resolveAccount } from "@/lib/paystack/banks";
import { BusinessModel } from "@/models/business";
import { requireConfirmedEmail } from "@/lib/onboarding/email";
import { WalletSecurityModel } from "@/models/wallet-security";

import { checkCode, checkPassword } from "./codes";
import { type Device } from "./devices";
import { notifyOwners } from "./owners";
import { cleanPin, pinOf, savePin } from "./pin";
import { BANK_WAIT_HOURS, mayWithdraw, ownerOnly, securityOf } from "./settings";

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
