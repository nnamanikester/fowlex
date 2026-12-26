import "server-only";

import type { ClientSession } from "mongoose";

import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { can } from "@/lib/auth/permissions";
import { connectDb } from "@/lib/db";
import { type WalletSecurityDoc, WalletSecurityModel } from "@/models/wallet-security";

import { checkCode, checkPassword } from "./codes";

export const CODE_MINUTES = 10;
export const CODE_TRIES = 5;
export const CODES_PER_HOUR = 5;
export const CODE_GAP_SECONDS = 30;
export const PIN_TRIES = 5;
export const PIN_LOCK_MINUTES = 30;
/** After the bank account is added or changed, nothing is withdrawn for this long. */
export const BANK_WAIT_HOURS = 48;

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

export const ownerOnly = (user: CurrentUser) => {
  if (user.role !== "owner") throw new HttpError(403, "forbidden", "Only an owner can change this.");
};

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
