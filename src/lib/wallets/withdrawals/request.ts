import "server-only";

import { createHash } from "node:crypto";
import { Types } from "mongoose";

import { holdPayout } from "../payouts";
import {
  accountLabel,
  bankReadyAt,
  BANK_WAIT_HOURS,
  checkCode,
  checkPin,
  type Device,
  mayWithdraw,
  notifyOwners,
  ownersOf,
  securityOf,
} from "../security";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { connectDb, withTransaction } from "@/lib/db";
import { appOrigin } from "@/lib/emails/send";
import { withdrawalAsked } from "@/lib/emails/templates";
import { formatMoney } from "@/lib/money";
import { regionOfBusiness } from "@/lib/money/region";
import { chargesForBusiness } from "@/lib/money/schedule";
import { type ReviewReason, WithdrawalModel, type WithdrawalStatus } from "@/models/withdrawal";

import { APPROVAL_HOURS, COUNTED, type WithdrawalRules, frozenWhy, withdrawalRules } from "./rules";
import { sendWithdrawal } from "./sending";
import { type Lean, type WithdrawalView, withdrawalView } from "./views";

// ——— Asking for one ———

const KEY_RE = /^[A-Za-z0-9-]{8,64}$/;
/** Paystack's reference (16 to 50 characters, Fowlex-wide), the same for the same request. */
export const referenceFor = (businessId: string, key: string) =>
  `fwx-wd-${businessId}-${createHash("sha256").update(key).digest("hex").slice(0, 16)}`;

export const money = (amount: number, currency: string) => formatMoney(amount, currency);

/** Checks the amount against the country's rules and what this business took out in the last 24 hours. */
async function withinLimits(businessId: string, amount: number, rules: WithdrawalRules, now: Date) {
  const m = (n: number) => money(n, rules.currency);
  if (!Number.isSafeInteger(amount) || amount < 1)
    throw new HttpError(400, "invalid_amount", "Enter how much to withdraw.", "amountKobo");
  if (amount < rules.minMinor)
    throw new HttpError(400, "below_minimum", `The least you can withdraw is ${m(rules.minMinor)}.`, "amountKobo");
  if (amount > rules.maxPerWithdrawalMinor)
    throw new HttpError(
      400,
      "above_maximum",
      `The most you can withdraw at once is ${m(rules.maxPerWithdrawalMinor)}.`,
      "amountKobo",
    );
  const [day] = await WithdrawalModel.aggregate<{ total: number }>([
    {
      $match: {
        businessId: new Types.ObjectId(businessId),
        status: { $in: COUNTED },
        createdAt: { $gt: new Date(now.getTime() - 24 * 3_600_000) },
        deletedAt: null,
      },
    },
    { $group: { _id: null, total: { $sum: "$amountKobo" } } },
  ]);
  const taken = day?.total ?? 0;
  if (taken + amount > rules.maxPerDayMinor)
    throw new HttpError(
      400,
      "above_daily",
      `The most in 24 hours is ${m(rules.maxPerDayMinor)}, and ${m(taken)} has gone already: up to ${m(Math.max(0, rules.maxPerDayMinor - taken))} now.`,
      "amountKobo",
    );
}

/** Why Fowlex should look at it first, if anything. */
async function reviewReasonsFor(
  businessId: string,
  amount: number,
  rules: WithdrawalRules,
  device: Device,
  devices: string[],
  now: Date,
) {
  const reasons: ReviewReason[] = [];
  if (!(await WithdrawalModel.exists({ businessId, status: "success" }))) reasons.push("first");
  if (amount > rules.reviewAboveMinor) reasons.push("large");
  if (devices.length && !devices.includes(device.fingerprint)) reasons.push("new_device");
  const lastHour = await WithdrawalModel.countDocuments({
    businessId,
    createdAt: { $gt: new Date(now.getTime() - 3_600_000) },
  });
  if (lastHour >= rules.maxPerHour) reasons.push("many");
  return reasons;
}

/**
 * Asks for a withdrawal (see the top of this file). The same `key` again returns the withdrawal it
 * already made, sending nothing more. Returns the withdrawal as it stands after Paystack's first
 * answer (or waiting for approval or review).
 */
export async function requestWithdrawal(
  user: CurrentUser,
  input: Record<string, unknown>,
  device: Device,
  now = new Date(),
): Promise<WithdrawalView> {
  await connectDb();
  const key = typeof input.key === "string" ? input.key : "";
  if (!KEY_RE.test(key)) throw new HttpError(400, "invalid", "Start the withdrawal again.", "key");
  const again = await WithdrawalModel.findOne({ businessId: user.businessId, key }).lean<Lean>();
  if (again) return withdrawalView(again);

  const security = await securityOf(user.businessId);
  if (!mayWithdraw(user, security)) throw new HttpError(403, "forbidden", "Your role can't withdraw.");
  const frozen = await frozenWhy(user.businessId);
  if (frozen) throw new HttpError(423, "frozen", frozen);
  if (!security.bank)
    throw new HttpError(409, "no_bank", "Add the business's bank account first: withdrawals only go there.");
  const ready = bankReadyAt(security, now);
  if (ready) {
    const hours = Math.ceil((ready.getTime() - now.getTime()) / 3_600_000);
    throw new HttpError(
      409,
      "bank_wait",
      `The bank account changed recently. For safety, withdrawals start ${BANK_WAIT_HOURS} hours after a change: in about ${hours} hour${hours === 1 ? "" : "s"}.`,
    );
  }
  const region = await regionOfBusiness(user.businessId);
  const rules = await withdrawalRules(region);
  const amount = input.amountKobo as number;
  await withinLimits(user.businessId, amount, rules, now);
  const pin = await checkPin(user, input.pin, now);
  const reference = referenceFor(user.businessId, key);
  await checkCode(user, "withdraw", input.code, { usedFor: reference, now });

  const charges = await chargesForBusiness(user.businessId, "payout", amount);
  const otherOwners = (await ownersOf(user.businessId)).filter((o) => String(o._id) !== user.id);
  const reasons = await reviewReasonsFor(user.businessId, amount, rules, device, pin.devices, now);
  const aboveTwoPerson = security.approvalAboveKobo !== null && amount > security.approvalAboveKobo;
  // Above the two-person amount with no other owner to approve it: Fowlex looks instead.
  if (aboveTwoPerson && !otherOwners.length && !reasons.includes("large")) reasons.push("large");
  const needsApproval = aboveTwoPerson && otherOwners.length > 0;
  const status: WithdrawalStatus = needsApproval ? "approval" : reasons.length ? "review" : "pending";
  const bank = security.bank;

  let made: Lean;
  try {
    made = await withTransaction(async (session) => {
      const [w] = await WithdrawalModel.create(
        [
          {
            businessId: user.businessId,
            createdBy: user.id,
            key,
            reference,
            amountKobo: amount,
            currency: region.currency,
            charges: { paystackFee: charges.paystackFee, fowlexCharge: charges.fowlexCharge, total: charges.total },
            status,
            requestedBy: { id: user.id, name: user.name },
            bank: {
              recipientCode: bank.recipientCode,
              bankName: bank.bankName,
              accountNumber: bank.accountNumber,
              accountName: bank.accountName,
            },
            approval: needsApproval
              ? {
                  aboveKobo: security.approvalAboveKobo as number,
                  expiresAt: new Date(now.getTime() + APPROVAL_HOURS * 3_600_000),
                }
              : null,
            reviewReasons: reasons,
            device,
            // Its own clock: the limits count from when it was asked for.
            createdAt: now,
          },
        ],
        { session },
      );
      const line = await holdPayout({
        businessId: user.businessId,
        reference,
        charges,
        purpose: `Withdrawal to ${accountLabel(bank)}`,
        counterparty: { name: bank.accountName, bankName: bank.bankName, accountNumber: bank.accountNumber },
        details: { withdrawalId: String(w._id) },
        category: "withdrawal",
        session,
      });
      await WithdrawalModel.updateOne({ _id: w._id }, { $set: { walletTxId: line._id } }, { session });
      return { ...(w.toObject() as Lean), walletTxId: line._id };
    });
  } catch (error) {
    // The same request twice at once: the first one made it.
    if ((error as { code?: number }).code === 11000) {
      return withdrawalView((await WithdrawalModel.findOne({ businessId: user.businessId, key }).lean<Lean>())!);
    }
    throw error;
  }

  await notifyOwners(user.businessId, (owner) =>
    withdrawalAsked({
      name: owner.name,
      by: user.name,
      amount,
      currency: region.currency,
      account: accountLabel(bank),
      status,
      link: `${appOrigin()}/wallet`,
    }),
  );
  if (status === "pending") await sendWithdrawal(made._id, now);
  return withdrawalView((await WithdrawalModel.findById(made._id).lean<Lean>())!);
}
