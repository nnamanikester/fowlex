import "server-only";

import { bankReadyAt, mayWithdraw, pinOf, securityOf } from "../security";
import { available, businessWallet } from "../service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { type PageAsk, type Paged, pagedOf, skipOf } from "@/lib/paging";
import { regionOfBusiness } from "@/lib/money/region";
import { chargesForBusiness } from "@/lib/money/schedule";
import { type ReviewReason, type WithdrawalDoc, WithdrawalModel, type WithdrawalStatus } from "@/models/withdrawal";

import { type WithdrawalRules, frozenWhy, withdrawalRules } from "./rules";

// ——— What screens show ———

export type WithdrawalView = {
  id: string;
  reference: string;
  amountKobo: number;
  currency: string;
  charges: { paystackFee: number; fowlexCharge: number; total: number };
  status: WithdrawalStatus;
  requestedBy: { id: string; name: string };
  bank: { bankName: string; accountNumber: string; accountName: string };
  approval: { expiresAt: string; byName: string | null } | null;
  reviewReasons: ReviewReason[];
  decision: { by: string; approved: boolean; reason: string } | null;
  failure: string;
  createdAt: string;
  settledAt: string | null;
};

export type Lean = WithdrawalDoc & { createdAt: Date };

export const withdrawalView = (w: Lean): WithdrawalView => ({
  id: String(w._id),
  reference: w.reference,
  amountKobo: w.amountKobo,
  currency: w.currency,
  charges: { ...(w.charges as WithdrawalView["charges"]) },
  status: w.status as WithdrawalStatus,
  requestedBy: { id: String(w.requestedBy.id), name: w.requestedBy.name },
  bank: {
    bankName: w.bank.bankName as string,
    accountNumber: `••••${w.bank.accountNumber.slice(-4)}`,
    accountName: w.bank.accountName,
  },
  approval: w.approval ? { expiresAt: w.approval.expiresAt.toISOString(), byName: w.approval.by?.name || null } : null,
  reviewReasons: w.reviewReasons as ReviewReason[],
  decision: w.decision ? { by: w.decision.by, approved: w.decision.approved, reason: w.decision.reason } : null,
  failure: w.failure as string,
  createdAt: w.createdAt.toISOString(),
  settledAt: w.settledAt ? w.settledAt.toISOString() : null,
});

/** Everything the wallet page's withdraw part needs, for this person. */
export type WithdrawPanel = {
  currency: string;
  availableKobo: number;
  can: { withdraw: boolean; manage: boolean };
  bank: { bankName: string; accountNumber: string; accountName: string; setByName: string } | null;
  /** When withdrawals may start after a bank change; null when they may now. */
  bankReadyAt: string | null;
  pin: { set: boolean; lockedUntil: string | null };
  frozen: string | null;
  financeMayWithdraw: boolean;
  approvalAboveKobo: number | null;
  rules: WithdrawalRules;
  /** Withdrawals another owner asked for that this person may approve now: every one, never paged. */
  waiting: (WithdrawalView & { canApprove: boolean })[];
  /** The business's withdrawals, newest first, a page at a time. */
  withdrawals: Paged<WithdrawalView & { canApprove: boolean }>;
};

/** Withdrawals a page on the wallet page. */
export const WITHDRAWALS_PAGE = 20;

export async function withdrawPanel(
  user: CurrentUser,
  now = new Date(),
  ask: PageAsk = { page: 1, size: WITHDRAWALS_PAGE },
): Promise<WithdrawPanel> {
  await connectDb();
  const region = await regionOfBusiness(user.businessId);
  const mine = { businessId: user.businessId };
  const [security, wallet, pin, rules, frozen, recent, total, approvals] = await Promise.all([
    securityOf(user.businessId),
    businessWallet(user.businessId, { region }),
    pinOf(user),
    withdrawalRules(region),
    frozenWhy(user.businessId),
    WithdrawalModel.find(mine).sort({ createdAt: -1, _id: -1 }).skip(skipOf(ask)).limit(ask.size).lean<Lean[]>(),
    WithdrawalModel.countDocuments(mine),
    user.role === "owner"
      ? WithdrawalModel.find({ ...mine, status: "approval", "approval.expiresAt": { $gt: now } })
          .sort({ createdAt: -1, _id: -1 })
          .lean<Lean[]>()
      : Promise.resolve([]),
  ]);
  const shown = (w: Lean) => ({
    ...withdrawalView(w),
    canApprove:
      w.status === "approval" &&
      user.role === "owner" &&
      String(w.requestedBy.id) !== user.id &&
      !!w.approval &&
      w.approval.expiresAt > now,
  });
  const ready = bankReadyAt(security, now);
  return {
    currency: region.currency,
    availableKobo: available(wallet),
    can: { withdraw: mayWithdraw(user, security), manage: user.role === "owner" },
    bank: security.bank
      ? {
          bankName: security.bank.bankName as string,
          accountNumber: `••••${security.bank.accountNumber.slice(-4)}`,
          accountName: security.bank.accountName,
          setByName: security.bank.setByName as string,
        }
      : null,
    bankReadyAt: ready ? ready.toISOString() : null,
    pin: {
      set: !!pin,
      lockedUntil: pin?.lockedUntil && pin.lockedUntil > now ? pin.lockedUntil.toISOString() : null,
    },
    frozen,
    financeMayWithdraw: security.financeMayWithdraw,
    approvalAboveKobo: security.approvalAboveKobo,
    rules,
    waiting: approvals.map(shown).filter((w) => w.canApprove),
    withdrawals: pagedOf(recent.map(shown), total, ask),
  };
}

/** What withdrawing `amount` would come to: the charges on it, and whether the wallet covers it. */
export async function previewWithdrawal(user: CurrentUser, amountInput: unknown) {
  const amount = Number(amountInput);
  if (!Number.isSafeInteger(amount) || amount < 1)
    throw new HttpError(400, "invalid_amount", "Enter how much to withdraw.", "amountKobo");
  const [charges, wallet] = await Promise.all([
    chargesForBusiness(user.businessId, "payout", amount),
    businessWallet(user.businessId),
  ]);
  return { charges, availableKobo: available(wallet), enough: available(wallet) >= charges.total };
}
