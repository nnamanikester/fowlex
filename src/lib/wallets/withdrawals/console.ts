import "server-only";

import { Types } from "mongoose";

import { holdPayout } from "../payouts";
import { accountLabel, notifyOwners, securityOf } from "../security";
import { available, businessWallet } from "../service";
import { adminAction } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { appOrigin } from "@/lib/emails/send";
import { withdrawalOutcome } from "@/lib/emails/templates";
import { chargesForBusiness } from "@/lib/money/schedule";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { PlatformSettingsModel } from "@/models/platform-settings";
import { WalletSecurityModel } from "@/models/wallet-security";
import { WithdrawalModel, type WithdrawalStatus } from "@/models/withdrawal";

import { giveBack, tellOutcome } from "./outcome";
import { frozenWhy, needReason } from "./rules";
import { sendWithdrawal } from "./sending";
import { type Lean, withdrawalView } from "./views";

/**
 * Fowlex's review of a withdrawal (withdrawal.review, a reason, audited): approved, it goes to the
 * bank; rejected, its money is back in the wallet. The owners hear either way.
 */
export async function reviewWithdrawal(id: string, input: Record<string, unknown>, now = new Date()) {
  const reason = needReason(input);
  if (typeof input.approve !== "boolean") throw new HttpError(400, "invalid", "Approve or reject it.", "approve");
  const approve = input.approve;
  await connectDb();
  const w = Types.ObjectId.isValid(id)
    ? await WithdrawalModel.findOne({ _id: id }).setOptions(ALL_BUSINESSES).lean<Lean>()
    : null;
  if (!w || w.status !== "review") throw new HttpError(404, "not_found", "That withdrawal isn't waiting for review.");
  const admin = currentAdmin();
  const decision = { by: `${admin?.name} (Fowlex)`, approved: approve, reason, at: now };
  const after = await adminAction(
    {
      action: "withdrawal.review",
      kind: approve ? "approve" : "reject",
      target: { businessId: w.businessId, type: "withdrawal", id: w._id },
      reason,
      before: { status: w.status, amountKobo: w.amountKobo, reviewReasons: w.reviewReasons },
      after: (r: Lean | null) => ({ status: r?.status }),
    },
    async (session) => {
      if (!approve) return giveBack(w, "rejected", { failure: reason, decision: { ...decision }, session });
      return WithdrawalModel.findOneAndUpdate(
        { _id: w._id, status: "review" },
        { $set: { status: "pending", decision } },
        { session, returnDocument: "after", ...ALL_BUSINESSES },
      ).lean<Lean>();
    },
  );
  if (!after) throw new HttpError(409, "not_waiting", "That withdrawal was decided already.");
  if (approve) await sendWithdrawal(w._id, now);
  else await tellOutcome(after);
  return withdrawalView((await WithdrawalModel.findOne({ _id: w._id }).setOptions(ALL_BUSINESSES).lean<Lean>())!);
}

/**
 * Freezes (or unfreezes) withdrawals for one business (`businessId`) or for every business
 * (withdrawals.freeze, a reason, audited). Frozen, nothing new is asked for or sent; what's held
 * stays held until it's unfrozen or rejected.
 */
export async function freezeWithdrawals(input: Record<string, unknown>, now = new Date()) {
  const reason = needReason(input);
  if (typeof input.frozen !== "boolean") throw new HttpError(400, "invalid", "Freeze or unfreeze.", "frozen");
  const frozen = input.frozen;
  const businessId = typeof input.businessId === "string" && input.businessId ? input.businessId : null;
  await connectDb();
  if (
    businessId &&
    !(Types.ObjectId.isValid(businessId) && (await asPlatform(() => BusinessModel.exists({ _id: businessId }))))
  )
    throw new HttpError(404, "not_found", "That business isn't here.");
  const admin = currentAdmin();
  const state = frozen ? { at: now, byName: admin?.name as string, reason } : null;
  await adminAction(
    {
      action: "withdrawals.freeze",
      kind: frozen ? "freeze" : "unfreeze",
      target: { businessId, type: businessId ? "business" : "platform", id: businessId ?? "all" },
      reason,
      after: { frozen },
    },
    (session) =>
      businessId
        ? WalletSecurityModel.updateOne({ businessId }, { $set: { frozen: state } }, { upsert: true, session })
        : PlatformSettingsModel.updateOne(
            { key: "platform" },
            { $set: { withdrawalsFrozen: state } },
            { upsert: true, session },
          ),
  );
  return { businessId, frozen };
}

/**
 * Sends a failed withdrawal again, once (withdrawal.review, a reason, audited): a new withdrawal
 * for the same amount to the same account, its money held again on the wallet in the same
 * transaction, then sent. Never while frozen, never to a bank account that has changed since, never
 * twice (the failed one names its retry), and only with the money still in the wallet.
 */
export async function retryWithdrawal(id: string, input: Record<string, unknown>, now = new Date()) {
  const reason = needReason(input);
  await connectDb();
  const w = Types.ObjectId.isValid(id)
    ? await WithdrawalModel.findOne({ _id: id }).setOptions(ALL_BUSINESSES).lean<Lean>()
    : null;
  if (!w) throw new HttpError(404, "not_found", "That withdrawal isn't here.");
  if (w.status !== "failed") throw new HttpError(409, "not_failed", "Only a failed transfer can be sent again.");
  if (w.retriedAs) throw new HttpError(409, "retried", "It has been sent again already.");
  if (accountProblem(w.failure as string))
    throw new HttpError(
      409,
      "fix_bank",
      "It failed because of the bank account itself: the same account would fail again. The owners must fix it first.",
    );
  const businessId = String(w.businessId);
  if (await frozenWhy(businessId))
    throw new HttpError(423, "frozen", "Withdrawals are frozen for this business: unfreeze them first.");
  const security = await securityOf(businessId);
  if (!security.bank || security.bank.recipientCode !== w.bank.recipientCode)
    throw new HttpError(409, "bank_changed", "The business's bank account has changed since: it should ask again.");
  const charges = await chargesForBusiness(businessId, "payout", w.amountKobo);
  const wallet = await businessWallet(businessId);
  if (available(wallet) < charges.total)
    throw new HttpError(409, "short", "The wallet doesn't hold enough for it any more.");
  const admin = currentAdmin();
  const reference = `${w.reference}-r1`;
  const made = await adminAction(
    {
      action: "withdrawal.review",
      kind: "retry",
      target: { businessId: w.businessId, type: "withdrawal", id: w._id },
      reason,
      before: { status: w.status, failure: w.failure },
      after: (r: { id: string }) => ({ retriedAs: r.id, reference }),
    },
    async (session) => {
      // Claimed first: a second retry at the same time finds it taken.
      const claimed = await WithdrawalModel.updateOne(
        { _id: w._id, retriedAs: null },
        { $set: { retriedAs: new Types.ObjectId() } },
        { session, ...ALL_BUSINESSES },
      );
      if (!claimed.modifiedCount) throw new HttpError(409, "retried", "It has been sent again already.");
      const [again] = await WithdrawalModel.create(
        [
          {
            businessId: w.businessId,
            createdBy: w.createdBy,
            key: `${w.key}:retry`,
            reference,
            amountKobo: w.amountKobo,
            currency: w.currency,
            charges: { paystackFee: charges.paystackFee, fowlexCharge: charges.fowlexCharge, total: charges.total },
            status: "pending" as WithdrawalStatus,
            requestedBy: { id: w.requestedBy.id, name: w.requestedBy.name },
            bank: {
              recipientCode: w.bank.recipientCode,
              bankName: w.bank.bankName ?? "",
              accountNumber: w.bank.accountNumber,
              accountName: w.bank.accountName,
            },
            reviewReasons: [],
            decision: { by: `${admin?.name} (Fowlex)`, approved: true, reason, at: now },
            device: {
              fingerprint: w.device?.fingerprint ?? "",
              ip: w.device?.ip ?? "",
              userAgent: w.device?.userAgent ?? "",
            },
            retryOf: w._id,
            createdAt: now,
          },
        ],
        { session },
      );
      await WithdrawalModel.updateOne(
        { _id: w._id },
        { $set: { retriedAs: again._id } },
        { session, ...ALL_BUSINESSES },
      );
      const line = await holdPayout({
        businessId,
        reference,
        charges,
        purpose: `Withdrawal to ${accountLabel(w.bank)}, sent again`,
        counterparty: {
          name: w.bank.accountName,
          bankName: w.bank.bankName as string,
          accountNumber: w.bank.accountNumber,
        },
        details: { withdrawalId: String(again._id), retryOf: String(w._id) },
        category: "withdrawal",
        session,
      });
      await WithdrawalModel.updateOne({ _id: again._id }, { $set: { walletTxId: line._id } }, { session });
      return { id: String(again._id) };
    },
  );
  await sendWithdrawal(made.id, now);
  return withdrawalView((await WithdrawalModel.findOne({ _id: made.id }).setOptions(ALL_BUSINESSES).lean<Lean>())!);
}

/**
 * Whether a failed transfer failed because of the bank account itself (an invalid number, a name
 * that doesn't match, a closed or restricted account): sending it again to the same account would
 * fail again, so only the owners fixing the account helps. A passing failure (the bank down, a
 * timeout, Paystack busy) can be sent again.
 */
export function accountProblem(failure: string) {
  return /\baccount\b[^.]*\b(invalid|closed|dormant|restricted|blocked|frozen|not found|doesn'?t match|does not match|mismatch)\b|\b(invalid|unknown|closed|dormant)\b[^.]*\baccount\b|resolve (the )?account|name mismatch/i.test(
    failure,
  );
}

/**
 * Tells the owners again, from the console (withdrawal.review, a reason, audited), that a withdrawal
 * failed because of their bank account, and that they must fix it on the wallet page before asking
 * again: the same email that told them it failed, with that step added.
 */
export async function remindBankFix(id: string, input: Record<string, unknown>) {
  const reason = needReason(input);
  await connectDb();
  const w = Types.ObjectId.isValid(id)
    ? await WithdrawalModel.findOne({ _id: id }).setOptions(ALL_BUSINESSES).lean<Lean>()
    : null;
  if (!w) throw new HttpError(404, "not_found", "That withdrawal isn't here.");
  if (w.status !== "failed" || !accountProblem(w.failure as string))
    throw new HttpError(409, "not_bank", "Only a transfer that failed because of the bank account needs this.");
  await adminAction(
    {
      action: "withdrawal.review",
      kind: "remind",
      target: { businessId: w.businessId, type: "withdrawal", id: w._id },
      reason,
      after: { told: "owners" },
    },
    async () => null,
  );
  await notifyOwners(w.businessId, (owner) =>
    withdrawalOutcome({
      name: owner.name,
      amount: w.amountKobo,
      currency: w.currency,
      account: accountLabel(w.bank),
      status: w.status,
      reason: `${w.failure} Fix the business's bank account on the wallet page, then ask for the withdrawal again: the money is back in the wallet.`,
      link: `${appOrigin()}/wallet`,
    }),
  );
  return { told: true };
}
