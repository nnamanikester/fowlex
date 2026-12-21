import "server-only";

import { createHash } from "node:crypto";

import { type ClientSession, Types } from "mongoose";

import { release } from "./ledger";
import { holdPayout, payoutSent, payoutUndone } from "./payouts";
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
  pinOf,
  securityOf,
} from "./security";
import { available, businessWallet } from "./service";
import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { canAdmin } from "@/lib/admin/permissions";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import { PAGE_SIZE, type PageAsk, type Paged, pagedOf, skipOf } from "@/lib/paging";
import { appOrigin } from "@/lib/emails/send";
import { withdrawalAsked, withdrawalOutcome } from "@/lib/emails/templates";
import { formatMoney } from "@/lib/money";
import { type MoneyRegion, moneyConfig, moneyConfigs, type WithdrawalLimits } from "@/lib/money/countries";
import { regionOfBusiness } from "@/lib/money/region";
import { chargesForBusiness } from "@/lib/money/schedule";
import { isProviderTrouble } from "@/lib/paystack/client";
import { initiateTransfer, verifyTransfer } from "@/lib/paystack/transfers";
import { refusal } from "@/lib/payouts/service";
import { ALL_BUSINESSES, asPlatform, inBusiness } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { nextSequence } from "@/models/counter";
import { ExpenseModel } from "@/models/expense";
import { PlatformSettingsModel } from "@/models/platform-settings";
import { WalletSecurityModel } from "@/models/wallet-security";
import { type ReviewReason, type WithdrawalDoc, WithdrawalModel, type WithdrawalStatus } from "@/models/withdrawal";
import { WithdrawalPinModel } from "@/models/withdrawal-pin";

/**
 * The business taking money out of its wallet to its own verified bank account (5.8), in the same
 * hold-then-send order as a payout (src/lib/wallets/payouts.ts, category `withdrawal`):
 *
 * 1. Asked for by someone who may withdraw (src/lib/wallets/security.ts), with their PIN and a
 *    two-step code, within the country's limits, never within 48 hours of a bank change, never
 *    while frozen. The screen sends one idempotency key per request: the same key again is the same
 *    withdrawal (a double tap sends one transfer).
 * 2. In one transaction, the Withdrawal is saved and its total held on the wallet.
 * 3. It waits, if it must: for a second owner (above the business's two-person amount, 24 hours),
 *    then for Fowlex's review (the business's first withdrawal, above the platform's amount, a new
 *    device, too many in an hour). Every owner is emailed.
 * 4. Paystack is asked (the reference is its idempotency key); its answer, the webhook, Check in
 *    the console or the settle pass settle it once: sent (the hold settles, the platform wallet
 *    gives up what left Paystack), failed (released) or returned (reversed). Refused, expired or
 *    cancelled before sending: released.
 */

export const APPROVAL_HOURS = 24;
/** Statuses that count towards the day's limit: anything not given back. */
const COUNTED: WithdrawalStatus[] = ["approval", "review", "pending", "otp", "success"];

// ——— The rules ———

export type WithdrawalRules = WithdrawalLimits & MoneyRegion;
type SavedRules = Partial<WithdrawalLimits> & MoneyRegion;

const same = (a: MoneyRegion, b: MoneyRegion) => a.countryCode === b.countryCode && a.currency === b.currency;

async function platformSettings(session?: ClientSession) {
  await connectDb();
  return PlatformSettingsModel.findOne({ key: "platform" }, { withdrawalRules: 1, withdrawalsFrozen: 1 })
    .session(session ?? null)
    .lean();
}

function mergedRules(region: MoneyRegion, saved: SavedRules[]): WithdrawalRules {
  const base = moneyConfig(region).withdrawal;
  const over = saved.find((s) => same(s, region));
  const pick = (k: keyof WithdrawalLimits) => (typeof over?.[k] === "number" ? (over[k] as number) : base[k]);
  return {
    countryCode: region.countryCode,
    currency: region.currency,
    minMinor: pick("minMinor"),
    maxPerWithdrawalMinor: pick("maxPerWithdrawalMinor"),
    maxPerDayMinor: pick("maxPerDayMinor"),
    reviewAboveMinor: pick("reviewAboveMinor"),
    maxPerHour: pick("maxPerHour"),
  };
}

/** The withdrawal rules in force for a country and currency: the console's, else the country's. */
export async function withdrawalRules(region: MoneyRegion, session?: ClientSession) {
  return mergedRules(region, ((await platformSettings(session))?.withdrawalRules ?? []) as SavedRules[]);
}

/** Every country's rules, for the console. */
export async function allWithdrawalRules() {
  const saved = ((await platformSettings())?.withdrawalRules ?? []) as SavedRules[];
  return moneyConfigs().map((c) => mergedRules(c, saved));
}

const reasonOf = (input: Record<string, unknown>) => (typeof input.reason === "string" ? input.reason.trim() : "");

function needReason(input: Record<string, unknown>) {
  const reason = reasonOf(input);
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  return reason;
}

/**
 * Saves one country's withdrawal rules from the console (withdrawals.freeze), with a reason, in the
 * admin audit log with the rules before and after. Applies to every withdrawal asked for from then.
 */
export async function saveWithdrawalRules(input: Record<string, unknown>) {
  const reason = needReason(input);
  const region = { countryCode: String(input.countryCode), currency: String(input.currency) };
  const config = moneyConfigs().find((c) => same(c, region));
  if (!config) throw new HttpError(400, "invalid", "Fowlex doesn't move money in that country and currency.");
  const fields = ["minMinor", "maxPerWithdrawalMinor", "maxPerDayMinor", "reviewAboveMinor", "maxPerHour"] as const;
  const rules = Object.fromEntries(fields.map((f) => [f, input[f]])) as WithdrawalLimits;
  for (const f of fields)
    if (!(typeof rules[f] === "number" && Number.isSafeInteger(rules[f]) && rules[f] >= 0))
      throw new HttpError(400, "invalid", "Each limit is a whole amount, never below 0.", f);
  if (rules.minMinor > rules.maxPerWithdrawalMinor || rules.maxPerWithdrawalMinor > rules.maxPerDayMinor)
    throw new HttpError(
      400,
      "invalid",
      "The least, then most at once, then most in a day: each at least the one before.",
      "maxPerWithdrawalMinor",
    );
  if (rules.maxPerHour < 1) throw new HttpError(400, "invalid", "At least one withdrawal an hour.", "maxPerHour");
  const before = await withdrawalRules(region);
  const others = (((await platformSettings())?.withdrawalRules ?? []) as SavedRules[]).filter((s) => !same(s, region));
  const after = { ...region, ...rules };
  return adminAction(
    {
      action: "withdrawals.freeze",
      kind: "withdrawal_rules",
      target: { type: "withdrawal_rules", id: `${region.countryCode}:${region.currency}` },
      reason,
      before,
      after,
    },
    async (session) => {
      await PlatformSettingsModel.updateOne(
        { key: "platform" },
        { $set: { withdrawalRules: [...others, after] } },
        { upsert: true, session, runValidators: true },
      );
      return after;
    },
  );
}

/** Why withdrawals are stopped for this business now, in words; null when they aren't. */
async function frozenWhy(businessId: unknown, session?: ClientSession) {
  const [settings, security] = await Promise.all([platformSettings(session), securityOf(businessId, session)]);
  if (settings?.withdrawalsFrozen)
    return "Fowlex has paused all withdrawals for now. Your money is safe in the wallet.";
  if (security.frozen)
    return "Fowlex has paused withdrawals for your business. Your money is safe in the wallet: contact Fowlex to sort it out.";
  return null;
}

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

type Lean = WithdrawalDoc & { createdAt: Date };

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

// ——— Asking for one ———

const KEY_RE = /^[A-Za-z0-9-]{8,64}$/;
/** Paystack's reference (16 to 50 characters, Fowlex-wide), the same for the same request. */
export const referenceFor = (businessId: string, key: string) =>
  `fwx-wd-${businessId}-${createHash("sha256").update(key).digest("hex").slice(0, 16)}`;

const money = (amount: number, currency: string) => formatMoney(amount, currency);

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

// ——— A second owner ———

async function loadForBusiness(user: CurrentUser, id: string) {
  await connectDb();
  const w = Types.ObjectId.isValid(id)
    ? await WithdrawalModel.findOne({ _id: id, businessId: user.businessId }).lean<Lean>()
    : null;
  if (!w) throw new HttpError(404, "not_found", "That withdrawal isn't here.");
  return w;
}

/**
 * Another owner approves a withdrawal waiting for them, with their own PIN and a two-step code: it
 * goes on to Fowlex's review if it needs one, else to the bank. Never the one who asked; never
 * after 24 hours (it expires, and the money is back).
 */
export async function approveWithdrawal(
  user: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  now = new Date(),
) {
  const w = await loadForBusiness(user, id);
  if (user.role !== "owner") throw new HttpError(403, "forbidden", "Only another owner can approve it.");
  if (String(w.requestedBy.id) === user.id)
    throw new HttpError(403, "own_withdrawal", "Another owner approves it: not the one who asked for it.");
  if (w.status !== "approval") throw new HttpError(409, "not_waiting", "That withdrawal isn't waiting for approval.");
  if (w.approval!.expiresAt <= now) {
    await giveBack(w, "expired", { failure: "No other owner approved it within 24 hours." });
    throw new HttpError(409, "expired", "It wasn't approved within 24 hours, so the money is back in the wallet.");
  }
  await checkPin(user, input.pin, now);
  await checkCode(user, "approve", input.code, { usedFor: `approve:${w.reference}`, now });
  const next: WithdrawalStatus = w.reviewReasons.length ? "review" : "pending";
  const moved = await WithdrawalModel.updateOne(
    { _id: w._id, status: "approval" },
    { $set: { status: next, "approval.by": { id: user.id, name: user.name }, "approval.at": now } },
  );
  if (!moved.modifiedCount) throw new HttpError(409, "not_waiting", "That withdrawal isn't waiting for approval.");
  if (next === "pending") await sendWithdrawal(w._id, now);
  return withdrawalView((await WithdrawalModel.findById(w._id).lean<Lean>())!);
}

/** An owner stops a withdrawal waiting for approval (the one who asked can call it off too). */
export async function declineWithdrawal(user: CurrentUser, id: string) {
  const w = await loadForBusiness(user, id);
  if (user.role !== "owner" && String(w.requestedBy.id) !== user.id)
    throw new HttpError(403, "forbidden", "Only an owner can stop it.");
  if (w.status !== "approval") throw new HttpError(409, "not_waiting", "That withdrawal isn't waiting for approval.");
  const mine = String(w.requestedBy.id) === user.id;
  await giveBack(w, mine ? "cancelled" : "rejected", {
    failure: mine ? `${user.name} called it off.` : `${user.name} didn't approve it.`,
    decision: { by: user.name, approved: false, reason: "" },
  });
  return withdrawalView((await WithdrawalModel.findById(w._id).lean<Lean>())!);
}

// ——— Letting go of one that never went ———

/**
 * A withdrawal that never reached Paystack ends (rejected, expired or cancelled): its status moves
 * once and the hold is released in the same transaction, then the owners hear. Nothing if it moved
 * already.
 */
async function giveBack(
  w: Pick<Lean, "_id" | "walletTxId">,
  status: "rejected" | "expired" | "cancelled",
  {
    failure,
    decision,
    session,
  }: { failure: string; decision?: { by: string; approved: boolean; reason: string }; session?: ClientSession },
) {
  const run = async (s: ClientSession) => {
    const done = await WithdrawalModel.findOneAndUpdate(
      { _id: w._id, status: { $in: ["approval", "review", "pending"] }, sentAt: null },
      {
        $set: {
          status,
          failure: failure.slice(0, 300),
          settledAt: new Date(),
          ...(decision && { decision: { ...decision, at: new Date() } }),
        },
      },
      { session: s, returnDocument: "after", ...ALL_BUSINESSES },
    ).lean<Lean>();
    if (!done) return null;
    await release(done.walletTxId, { status: "cancelled", failure: failure.slice(0, 300), session: s });
    return done;
  };
  const done = session ? await run(session) : await withTransaction(run);
  if (done && !session) await tellOutcome(done);
  return done;
}

async function tellOutcome(w: Lean) {
  await notifyOwners(w.businessId, (owner) =>
    withdrawalOutcome({
      name: owner.name,
      amount: w.amountKobo,
      currency: w.currency,
      account: accountLabel(w.bank),
      status: w.status,
      reason: w.status === "success" ? "" : w.decision?.reason || (w.failure as string),
      link: `${appOrigin()}/wallet`,
    }),
  );
}

// ——— Sending, and Paystack's answer ———

/** Logs what failed and carries on: it's tried again by the next check or settle pass. */
const logged = (what: string) => (error: unknown) => {
  console.error(`[withdrawals] ${what}`, error);
  return null;
};

/**
 * Sends a withdrawal that's ready (pending, not yet sent) to Paystack, once: claimed by setting
 * `sentAt`, so two callers never both send it. Frozen withdrawals wait (still held); one whose bank
 * account changed since it was asked for is cancelled. Paystack not answering leaves it to be checked.
 */
export async function sendWithdrawal(id: unknown, now = new Date()) {
  await connectDb();
  const w = await WithdrawalModel.findOne({ _id: String(id) })
    .setOptions(ALL_BUSINESSES)
    .lean<Lean>();
  if (!w || w.status !== "pending" || w.sentAt) return;
  return inBusiness(w.businessId, async () => {
    if (await frozenWhy(w.businessId)) return;
    const security = await securityOf(w.businessId);
    if (!security.bank || (security.bankChangedAt && security.bankChangedAt > w.createdAt)) {
      await giveBack(w, "cancelled", { failure: "The bank account changed after it was asked for. Ask again." });
      return;
    }
    const claimed = await WithdrawalModel.updateOne(
      { _id: w._id, status: "pending", sentAt: null },
      { $set: { sentAt: now } },
    );
    if (!claimed.modifiedCount) return;
    let res;
    try {
      res = await initiateTransfer({
        amountKobo: w.amountKobo,
        recipient: w.bank.recipientCode,
        reference: w.reference,
        reason: `Fowlex wallet withdrawal`,
      });
    } catch {
      return; // No answer: it may or may not exist. Checked later, never sent again blind.
    }
    const transferId = res.data?.id === undefined || res.data?.id === null ? null : String(res.data.id);
    if (res.status) {
      await WithdrawalModel.updateOne({ _id: w._id }, { $set: { transferCode: res.data?.transfer_code, transferId } });
      if (res.data?.status === "otp")
        await settleWithdrawal(w.reference, "otp", { transferCode: res.data.transfer_code });
      else await syncWithdrawal(w.reference, now).catch(logged("checking"));
    } else if (/reference already exists/i.test(res.message) || isProviderTrouble(res)) {
      await syncWithdrawal(w.reference, now).catch(logged("checking"));
    } else await settleWithdrawal(w.reference, "failed", { failure: refusal(res.message) });
  });
}

const FROM: Record<"pending" | "otp" | "success" | "failed" | "reversed", WithdrawalStatus[]> = {
  pending: ["otp"],
  otp: ["pending"],
  success: ["pending", "otp"],
  failed: ["pending", "otp"],
  reversed: ["pending", "otp", "success"],
};

/**
 * Moves a sent withdrawal to Paystack's answer, once (a repeat changes nothing), with the wallets in
 * the same transaction: sent settles the hold and debits the platform wallet; failed releases it;
 * returned reverses both. A sent one's charges are booked once as the business's bank charges, and
 * the owners hear how it ended.
 */
export async function settleWithdrawal(
  reference: string,
  status: keyof typeof FROM,
  {
    feeKobo = 0,
    transferCode,
    transferId,
    failure = "",
  }: { feeKobo?: number; transferCode?: string | null; transferId?: string | null; failure?: string },
) {
  const done = await withTransaction(async (session) => {
    const w = await WithdrawalModel.findOneAndUpdate(
      { reference, status: { $in: FROM[status] } },
      {
        $set: {
          status,
          ...(transferCode && { transferCode }),
          ...(status === "success" && { feeKobo, settledAt: new Date() }),
          ...((status === "failed" || status === "reversed") && { failure, settledAt: new Date() }),
        },
      },
      { session, returnDocument: "after", ...ALL_BUSINESSES },
    ).lean<Lean>();
    if (!w) return null;
    if (status === "success") {
      await payoutSent(w, {
        feeKobo,
        transferCode: transferCode as string | null,
        transferId: transferId as string | null,
        session,
      });
      await bookCharges(w, session);
      await WithdrawalPinModel.updateOne(
        { businessId: w.businessId, userId: w.requestedBy.id },
        { $addToSet: { devices: w.device!.fingerprint } },
        { session },
      );
    } else if (status === "failed" || status === "reversed") await payoutUndone(w, { failure, session });
    return w;
  });
  if (done && status !== "pending" && status !== "otp") await tellOutcome(done);
  return done;
}

/** The charges on a sent withdrawal, as the business's bank-charges expense (once). */
async function bookCharges(w: Lean, session: ClientSession) {
  const charged = (w.charges!.paystackFee as number) + (w.charges!.fowlexCharge as number);
  if (!(charged > 0)) return;
  const today = lagosToday();
  const year = today.slice(0, 4);
  const seq = await nextSequence(String(w.businessId), `expense:${year}`, session);
  await ExpenseModel.create(
    [
      {
        farmId: null,
        businessId: w.businessId,
        createdBy: w.requestedBy.id,
        number: `EXP-${year}-${String(seq).padStart(4, "0")}`,
        date: today,
        category: "bank-charges",
        description: `Charges on withdrawing ${money(w.amountKobo, w.currency)} from the wallet`,
        payeeName: "Paystack",
        amountKobo: charged,
        method: "paystack",
        paymentStatus: "paid",
        paidOn: today,
        source: { kind: "withdrawal-fee", id: w._id },
      },
    ],
    { session },
  );
}

/**
 * Asks Paystack where a sent withdrawal stands and settles it to match: after sending, by the
 * webhook, by Check in the console and by the settle pass. Null when the reference isn't a
 * withdrawal; one not yet sent is left alone.
 */
export async function syncWithdrawal(reference: string, now = new Date()) {
  await connectDb();
  const w = await WithdrawalModel.findOne({ reference }).setOptions(ALL_BUSINESSES).lean<Lean>();
  if (!w) return null;
  if (w.sentAt && (w.status === "pending" || w.status === "otp")) {
    const found = await verifyTransfer(reference);
    if (!found) {
      if (w.status === "pending" && now.getTime() - w.sentAt.getTime() > 2 * 60_000)
        await settleWithdrawal(reference, "failed", {
          failure: "The transfer never reached Paystack. Nothing was sent; the money is back in the wallet.",
        });
    } else if (found.status === "success")
      await settleWithdrawal(reference, "success", {
        feeKobo: found.feeKobo,
        transferCode: found.transferCode,
        transferId: found.transferId,
      });
    else if (["failed", "abandoned", "rejected"].includes(found.status))
      await settleWithdrawal(reference, "failed", {
        failure: "The bank didn't accept the transfer. Nothing was sent.",
      });
    else if (found.status === "reversed")
      await settleWithdrawal(reference, "reversed", { failure: "The bank sent the money back." });
    else if (found.status === "otp" && w.status !== "otp")
      await settleWithdrawal(reference, "otp", { transferCode: found.transferCode });
  } else if (w.status === "success") {
    // A transfer reported returned after it landed.
    const found = await verifyTransfer(reference).catch(logged("checking"));
    if (found?.status === "reversed")
      await settleWithdrawal(reference, "reversed", { failure: "The bank sent the money back." });
  }
  return withdrawalView((await WithdrawalModel.findOne({ reference }).setOptions(ALL_BUSINESSES).lean<Lean>())!);
}

/**
 * For the settle pass (src/lib/wallets/jobs.ts): approvals past 24 hours expire (the money is back),
 * ready withdrawals not yet sent (approved, reviewed, or Paystack's first call failed) are sent, and
 * sent ones past 2 minutes are asked of Paystack. Each failure is logged and tried next time.
 */
export async function settleWaitingWithdrawals(now = new Date(), { businessId }: { businessId?: string } = {}) {
  await connectDb();
  const only = businessId ? { businessId: new Types.ObjectId(businessId) } : {};
  const [expiring, ready, sent] = await asPlatform(() =>
    Promise.all([
      WithdrawalModel.find({ ...only, status: "approval", "approval.expiresAt": { $lte: now } })
        .limit(200)
        .lean<Lean[]>(),
      WithdrawalModel.find({ ...only, status: "pending", sentAt: null }, { _id: 1 })
        .limit(200)
        .lean(),
      WithdrawalModel.find(
        { ...only, status: { $in: ["pending", "otp"] }, sentAt: { $lte: new Date(now.getTime() - 2 * 60_000) } },
        { reference: 1, status: 1 },
      )
        .limit(200)
        .lean(),
    ]),
  );
  let moved = 0;
  for (const w of expiring)
    if (
      await giveBack(w, "expired", { failure: "No other owner approved it within 24 hours." }).catch(logged("expiring"))
    )
      moved++;
  for (const w of ready) await sendWithdrawal(w._id, now).catch(logged("sending"));
  for (const w of sent) {
    const after = await syncWithdrawal(w.reference, now).catch(logged("checking"));
    if (after && after.status !== w.status) moved++;
  }
  return moved;
}

// ——— Fowlex's console ———

export type QueueRow = WithdrawalView & { businessId: string; businessName: string; frozen: boolean };

export type FrozenBusiness = { businessId: string; businessName: string; at: string; byName: string; reason: string };
export type WithdrawalQueue = {
  /** What waits for review, oldest first. */
  review: Paged<QueueRow>;
  /** The latest decided or on their way, newest first. */
  recent: Paged<QueueRow>;
  frozenAll: { at: string; byName: string; reason: string } | null;
  /** Businesses frozen one by one, the latest first. */
  frozenBusinesses: Paged<FrozenBusiness>;
  rules: WithdrawalRules[];
  can: { review: boolean; freeze: boolean };
};
/** Which page of each of the Withdrawals page's lists. */
export type QueueAsk = { review?: Partial<PageAsk>; recent?: Partial<PageAsk>; frozen?: Partial<PageAsk> };

async function namesOf(ids: string[]) {
  const businesses = await asPlatform(() =>
    BusinessModel.find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } }, { name: 1 }).lean(),
  );
  return new Map(businesses.map((b) => [String(b._id), b.name]));
}

const FROZEN = { "frozen.at": { $exists: true } };
const asked = (ask: Partial<PageAsk> = {}): PageAsk => ({ page: ask.page ?? 1, size: ask.size ?? PAGE_SIZE });

/**
 * The console's Withdrawals page: a page each of what waits for review, the latest and the
 * businesses frozen, each with its total; whether every business is frozen; and the rules.
 */
export async function withdrawalQueue(ask: QueueAsk = {}): Promise<WithdrawalQueue> {
  await connectDb();
  const want = { review: asked(ask.review), recent: asked(ask.recent), frozen: asked(ask.frozen) };
  const waiting = { status: "review" as const };
  const decided = { status: { $ne: "review" as const } };
  const [review, reviewTotal, recent, recentTotal, settings, frozen, frozenTotal] = await asPlatform(() =>
    Promise.all([
      WithdrawalModel.find(waiting)
        .sort({ createdAt: 1, _id: 1 })
        .skip(skipOf(want.review))
        .limit(want.review.size)
        .lean<Lean[]>(),
      WithdrawalModel.countDocuments(waiting),
      WithdrawalModel.find(decided)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skipOf(want.recent))
        .limit(want.recent.size)
        .lean<Lean[]>(),
      WithdrawalModel.countDocuments(decided),
      platformSettings(),
      WalletSecurityModel.find(FROZEN, { businessId: 1, frozen: 1 })
        .sort({ "frozen.at": -1, _id: -1 })
        .skip(skipOf(want.frozen))
        .limit(want.frozen.size)
        .lean(),
      WalletSecurityModel.countDocuments(FROZEN),
    ]),
  );
  const onPage = [...new Set([...review, ...recent].map((w) => String(w.businessId)))];
  const [names, frozenNow] = await Promise.all([
    namesOf([...new Set([...onPage, ...frozen.map((f) => String(f.businessId))])]),
    // Which of the withdrawals' businesses are frozen, wherever they are in the frozen list.
    asPlatform(() =>
      WalletSecurityModel.find(
        { businessId: { $in: onPage.map((id) => new Types.ObjectId(id)) }, ...FROZEN },
        { businessId: 1 },
      ).lean(),
    ),
  ]);
  const frozenIds = new Set(frozenNow.map((f) => String(f.businessId)));
  const row = (w: Lean): QueueRow => ({
    ...withdrawalView(w),
    businessId: String(w.businessId),
    businessName: names.get(String(w.businessId)) ?? "",
    frozen: frozenIds.has(String(w.businessId)),
  });
  const admin = currentAdmin();
  const all = settings?.withdrawalsFrozen;
  return {
    review: pagedOf(review.map(row), reviewTotal, want.review),
    recent: pagedOf(recent.map(row), recentTotal, want.recent),
    frozenAll: all ? { at: all.at.toISOString(), byName: all.byName as string, reason: all.reason as string } : null,
    frozenBusinesses: pagedOf(
      frozen.map((f) => ({
        businessId: String(f.businessId),
        businessName: names.get(String(f.businessId)) ?? "",
        at: f.frozen!.at.toISOString(),
        byName: f.frozen!.byName as string,
        reason: f.frozen!.reason as string,
      })),
      frozenTotal,
      want.frozen,
    ),
    rules: await allWithdrawalRules(),
    can: {
      review: !!admin && canAdmin(admin.role, "withdrawal.review"),
      freeze: !!admin && canAdmin(admin.role, "withdrawals.freeze"),
    },
  };
}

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
