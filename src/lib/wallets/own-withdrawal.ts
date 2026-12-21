import "server-only";

import { createHash } from "node:crypto";

import type { ClientSession } from "mongoose";

import { credit, debit, hold, release, reverse, settle } from "./ledger";
import { position } from "./platform";
import { businessWalletsTotal, platformWallet, walletMode } from "./service";
import { PAYSTACK_REGION } from "./treasury";
import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { canAdmin } from "@/lib/admin/permissions";
import { confirmWithAuthenticator } from "@/lib/admin/service";
import { HttpError } from "@/lib/auth/guard";
import { hashPassword, verifyPassword } from "@/lib/auth/hash";
import { connectDb, withTransaction } from "@/lib/db";
import { type PageAsk, type Paged, pagedOf, skipOf } from "@/lib/paging";
import { chargesFor, type FeeSchedule } from "@/lib/money/charges";
import { feeSchedule } from "@/lib/money/schedule";
import { formatMoney } from "@/lib/money";
import { createRecipient, resolveAccount } from "@/lib/paystack/banks";
import { isProviderTrouble } from "@/lib/paystack/client";
import { initiateTransfer, verifyTransfer } from "@/lib/paystack/transfers";
import { refusal } from "@/lib/payouts/service";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { PlatformUserModel } from "@/models/platform-user";
import { type PlatformWithdrawalDoc, PlatformWithdrawalModel } from "@/models/platform-withdrawal";
import { type TreasuryDoc, TreasuryModel } from "@/models/treasury";
import { type WalletTransactionDoc, WalletTransactionModel } from "@/models/wallet-transaction";

/**
 * Fowlex's own withdrawal (5.11): Fowlex takes its own money out of its Paystack balance, to its
 * company bank account, never touching what businesses hold.
 *
 * - Who: the treasury role (`treasury.withdraw`; super admins too), with their withdrawal PIN (set
 *   with their password and authenticator code) and an authenticator code each time, and a reason.
 *   Every one is in the admin audit log.
 * - Where to: only the company bank account set in the console (checked with the bank, a Paystack
 *   recipient), and nothing for 48 hours after it changes.
 * - How much: never more than `ours` (the platform wallet less every business wallet), less what's
 *   already set aside on the platform wallet (refunds and own withdrawals on their way), with
 *   Paystack's transfer fee counted in: held money can't leave.
 * - How: the amount and the fee are held on the platform wallet, then Paystack is asked (one
 *   reference per console request: a second click sends nothing more); Paystack's answer, the
 *   webhook or the settle pass settle it (a fee different from the one held is booked under the same
 *   reference, so reconciling matches it), release it, or reverse it when it comes back.
 */

export const OWN_BANK_WAIT_HOURS = 48;
export const OWN_PIN_TRIES = 5;
export const OWN_PIN_LOCK_MINUTES = 30;

const KEY_RE = /^[A-Za-z0-9-]{8,64}$/;
export const ownReference = (key: string) => `fwx-own-${createHash("sha256").update(key).digest("hex").slice(0, 24)}`;

const stateOf = (mode = walletMode(), session?: ClientSession) =>
  TreasuryModel.findOne({ mode })
    .session(session ?? null)
    .lean<TreasuryDoc>();

const reasonOf = (input: Record<string, unknown>) => (typeof input.reason === "string" ? input.reason.trim() : "");

function staff() {
  const admin = currentAdmin();
  if (!admin) throw new HttpError(401, "unauthenticated", "Sign in first.");
  if (!canAdmin(admin.role, "treasury.withdraw")) throw new HttpError(403, "forbidden", "Your role can't do this.");
  return admin;
}

async function needCode(adminId: string, code: unknown, now: Date) {
  if (!(await confirmWithAuthenticator(adminId, code, now)))
    throw new HttpError(400, "wrong_code", "That authenticator code isn't right, or was used already.", "code");
}

/** The fee Paystack charges for sending `amount`, as the schedule in force says. */
const feeFor = (amount: number, schedule: FeeSchedule) =>
  chargesFor({ kind: "payout", amount, schedule, planKey: null }).paystackFee;

/** The most that can be sent when `limit` (amount and fee together) may leave. */
export function largestWithdrawal(limit: number, schedule: FeeSchedule) {
  let best = 0;
  let lower = 1;
  for (const band of schedule.transfer) {
    const top = Math.min(band.upToMinor ?? Number.MAX_SAFE_INTEGER, limit - band.feeMinor);
    if (top >= lower && feeFor(top, schedule) + top <= limit) best = Math.max(best, top);
    if (band.upToMinor !== null) lower = band.upToMinor + 1;
  }
  return best;
}

/** What Fowlex may take out now: `ours` less what the platform wallet already sets aside. */
async function room(mode = walletMode()) {
  const [pos, platform] = await Promise.all([
    position(PAYSTACK_REGION, mode),
    platformWallet(PAYSTACK_REGION, { mode }),
  ]);
  return { ours: pos.ours, setAside: platform.held, limit: Math.max(0, pos.ours - platform.held) };
}

export type OwnWithdrawalView = {
  currency: string;
  oursKobo: number;
  setAsideKobo: number;
  /** The most that can be sent now, its fee on top. */
  largestKobo: number;
  bank: { bankName: string; accountNumber: string; accountName: string; setByName: string } | null;
  bankReadyAt: string | null;
  pinSet: boolean;
  can: boolean;
  /** A page of Fowlex's own withdrawals, newest first, with the total. */
  withdrawals: Paged<{
    id: string;
    amountKobo: number;
    feeKobo: number;
    status: string;
    byName: string;
    reason: string;
    failure: string;
    createdAt: string;
  }>;
};

/** Own withdrawals a page, unless asked for more: the Treasury card's few. */
export const OWN_PAGE = 5;

const bankReadyAt = (state: TreasuryDoc | null, now: Date) => {
  const at = state?.companyBankChangedAt;
  const ready = at ? new Date(at.getTime() + OWN_BANK_WAIT_HOURS * 3_600_000) : null;
  return ready && ready > now ? ready : null;
};

/** Fowlex's own withdrawal, as the Treasury page shows it. */
export async function ownWithdrawalView(now = new Date(), ask: Partial<PageAsk> = {}): Promise<OwnWithdrawalView> {
  await connectDb();
  const mode = walletMode();
  const admin = currentAdmin();
  const want = { page: ask.page ?? 1, size: ask.size ?? OWN_PAGE };
  const [state, r, schedule, recent, total, me] = await Promise.all([
    stateOf(mode),
    room(mode),
    feeSchedule(PAYSTACK_REGION),
    PlatformWithdrawalModel.find({ mode })
      .sort({ createdAt: -1, _id: -1 })
      .skip(skipOf(want))
      .limit(want.size)
      .lean<PlatformWithdrawalDoc[]>(),
    PlatformWithdrawalModel.countDocuments({ mode }),
    admin ? PlatformUserModel.findById(admin.id).select("+withdrawalPinHash").lean() : null,
  ]);
  const bank = state?.companyBank;
  const ready = bankReadyAt(state, now);
  return {
    currency: PAYSTACK_REGION.currency,
    oursKobo: r.ours,
    setAsideKobo: r.setAside,
    largestKobo: largestWithdrawal(r.limit, schedule),
    bank: bank
      ? {
          bankName: bank.bankName as string,
          accountNumber: `••••${bank.accountNumber.slice(-4)}`,
          accountName: bank.accountName,
          setByName: bank.setByName as string,
        }
      : null,
    bankReadyAt: ready ? ready.toISOString() : null,
    pinSet: !!me?.withdrawalPinHash,
    can: !!admin && canAdmin(admin.role, "treasury.withdraw"),
    withdrawals: pagedOf(
      recent.map((w) => ({
        id: String(w._id),
        amountKobo: w.amountKobo,
        feeKobo: w.feeKobo as number,
        status: w.status as string,
        byName: w.by!.name as string,
        reason: w.reason,
        failure: w.failure as string,
        createdAt: w.createdAt.toISOString(),
      })),
      total,
      want,
    ),
  };
}

/**
 * Sets Fowlex's company bank account for its own withdrawal (treasury.withdraw, an authenticator
 * code, a reason, audited): checked with the bank, made a Paystack recipient; nothing is withdrawn
 * for 48 hours after.
 */
export async function saveCompanyBank(input: Record<string, unknown>, now = new Date()) {
  const admin = staff();
  if (reasonOf(input).length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  await needCode(admin.id, input.code, now);
  const account = await resolveAccount(input.accountNumber, input.bankCode);
  const recipientCode = await createRecipient(account);
  const mode = walletMode();
  const bank = { ...account, recipientCode, verifiedAt: now, setByName: admin.name };
  const before = (await stateOf(mode))?.companyBank ?? null;
  await adminAction(
    {
      action: "treasury.withdraw",
      kind: "company_bank",
      target: { type: "treasury", id: mode },
      reason: reasonOf(input),
      before,
      after: bank,
    },
    (session) =>
      TreasuryModel.updateOne(
        { mode },
        { $set: { companyBank: bank, companyBankChangedAt: now } },
        { upsert: true, session },
      ),
  );
  return bank;
}

/** Sets (or resets) the staff member's withdrawal PIN: their password and authenticator code. */
export async function setOwnPin(input: Record<string, unknown>, now = new Date()) {
  const admin = staff();
  const pin = typeof input.pin === "string" ? input.pin.trim() : "";
  if (!/^\d{6}$/.test(pin)) throw new HttpError(400, "invalid_pin", "A PIN is six digits.", "pin");
  const user = await PlatformUserModel.findById(admin.id).select("+passwordHash");
  if (typeof input.password !== "string" || !(await verifyPassword(input.password, user?.passwordHash)))
    throw new HttpError(400, "wrong_password", "That isn't your password.", "password");
  await needCode(admin.id, input.code, now);
  await PlatformUserModel.updateOne(
    { _id: admin.id },
    { $set: { withdrawalPinHash: await hashPassword(pin), pinFailedTries: 0, pinLockedUntil: null } },
  );
  return { pinSet: true };
}

async function checkOwnPin(adminId: string, pin: unknown, now: Date) {
  const user = await PlatformUserModel.findById(adminId).select("+withdrawalPinHash").lean();
  if (!user?.withdrawalPinHash) throw new HttpError(409, "no_pin", "Set your withdrawal PIN first.", "pin");
  if (user.pinLockedUntil && user.pinLockedUntil > now)
    throw new HttpError(429, "pin_locked", "Too many wrong PINs: it's locked for now. Reset it.", "pin");
  if (typeof pin === "string" && (await verifyPassword(pin.trim(), user.withdrawalPinHash))) {
    await PlatformUserModel.updateOne({ _id: adminId }, { $set: { pinFailedTries: 0 } });
    return;
  }
  const tries = (user.pinFailedTries ?? 0) + 1;
  const locked = tries >= OWN_PIN_TRIES;
  await PlatformUserModel.updateOne(
    { _id: adminId },
    {
      $set: locked
        ? { pinFailedTries: 0, pinLockedUntil: new Date(now.getTime() + OWN_PIN_LOCK_MINUTES * 60_000) }
        : { pinFailedTries: tries },
    },
  );
  throw new HttpError(locked ? 429 : 400, locked ? "pin_locked" : "wrong_pin", "That PIN isn't right.", "pin");
}

/**
 * Fowlex's own withdrawal (see the top of this file): `{ amountKobo, pin, code, key, reason }`.
 * The same `key` again returns the one it made.
 */
export async function withdrawOwn(input: Record<string, unknown>, now = new Date()) {
  const admin = staff();
  await connectDb();
  const mode = walletMode();
  const key = typeof input.key === "string" ? input.key : "";
  if (!KEY_RE.test(key)) throw new HttpError(400, "invalid", "Start the withdrawal again.", "key");
  const again = await PlatformWithdrawalModel.findOne({ mode, key }).lean<PlatformWithdrawalDoc>();
  if (again) return again;
  const reason = reasonOf(input);
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  const state = await stateOf(mode);
  const bank = state?.companyBank;
  if (!bank) throw new HttpError(409, "no_bank", "Set Fowlex's company bank account first.");
  if (bankReadyAt(state, now))
    throw new HttpError(
      409,
      "bank_wait",
      `The company bank account changed recently: withdrawals start ${OWN_BANK_WAIT_HOURS} hours after.`,
    );
  const amount = input.amountKobo;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < 1)
    throw new HttpError(400, "invalid_amount", "Enter how much to withdraw.", "amountKobo");
  const schedule = await feeSchedule(PAYSTACK_REGION);
  const fee = feeFor(amount, schedule);
  const aboveOurs = (limit: number) => {
    if (amount + fee <= limit) return;
    const most = largestWithdrawal(limit, schedule);
    throw new HttpError(
      409,
      "above_ours",
      most > 0
        ? `That's more than Fowlex's own money: at most ${formatMoney(most, PAYSTACK_REGION.currency)} can go now, with Paystack's fee on top. What businesses hold never leaves.`
        : "Fowlex has nothing of its own to withdraw now: everything in Paystack is held for businesses.",
      "amountKobo",
    );
  };
  aboveOurs((await room(mode)).limit);
  await checkOwnPin(admin.id, input.pin, now);
  await needCode(admin.id, input.code, now);
  const reference = ownReference(key);
  let made: PlatformWithdrawalDoc;
  try {
    made = await adminAction(
      {
        action: "treasury.withdraw",
        kind: "withdraw",
        target: { type: "platform_withdrawal", id: reference },
        reason,
        after: { amountKobo: amount, feeKobo: fee, to: `${bank.bankName} ••••${bank.accountNumber.slice(-4)}` },
      },
      async (session) => {
        const platform = await platformWallet(PAYSTACK_REGION, { mode, session });
        // Again inside the transaction: two withdrawals at once both hold on the platform wallet, so
        // one is retried and finds the other's hold here, and together they never pass `ours`.
        const businesses = await businessWalletsTotal(PAYSTACK_REGION, mode);
        aboveOurs(platform.balance - businesses.balance - platform.held);
        const line = await hold(
          platform,
          {
            currency: PAYSTACK_REGION.currency,
            amount,
            charge: fee,
            category: "withdrawal",
            purpose: `Fowlex's own withdrawal to ${bank.accountName}`.slice(0, 300),
            counterparty: { name: bank.accountName, bankName: bank.bankName, accountNumber: bank.accountNumber },
            paystack: { reference },
            details: { reason },
          },
          { reference, actor: { type: "platform_user", id: admin.id, name: admin.name }, session },
        );
        const [w] = await PlatformWithdrawalModel.create(
          [
            {
              mode,
              key,
              reference,
              amountKobo: amount,
              feeKobo: fee,
              walletTxId: line._id,
              bank: {
                recipientCode: bank.recipientCode,
                bankName: bank.bankName,
                accountNumber: bank.accountNumber,
                accountName: bank.accountName,
              },
              by: { id: admin.id, name: admin.name },
              reason,
            },
          ],
          { session },
        );
        return w.toObject() as PlatformWithdrawalDoc;
      },
    );
  } catch (error) {
    if ((error as { code?: number }).code === 11000)
      return (await PlatformWithdrawalModel.findOne({ mode, key }).lean<PlatformWithdrawalDoc>())!;
    throw error;
  }
  await sendOwn(made, now);
  return (await PlatformWithdrawalModel.findById(made._id).lean<PlatformWithdrawalDoc>())!;
}

async function sendOwn(w: PlatformWithdrawalDoc, now: Date) {
  await PlatformWithdrawalModel.updateOne({ _id: w._id }, { $set: { sentAt: now } });
  let res;
  try {
    res = await initiateTransfer({
      amountKobo: w.amountKobo,
      recipient: w.bank.recipientCode,
      reference: w.reference,
      reason: "Fowlex withdrawal",
    });
  } catch {
    return; // No answer: checked later by the settle pass, never sent again blind.
  }
  if (res.status) {
    await PlatformWithdrawalModel.updateOne(
      { _id: w._id },
      {
        $set: { transferCode: res.data?.transfer_code, transferId: res.data?.id == null ? null : String(res.data.id) },
      },
    );
    if (res.data?.status === "otp") await settleOwn(w.reference, "otp", {});
    else await syncOwnWithdrawal(w.reference, now);
  } else if (/reference already exists/i.test(res.message) || isProviderTrouble(res))
    await syncOwnWithdrawal(w.reference, now);
  else await settleOwn(w.reference, "failed", { failure: refusal(res.message) });
}

const FROM = {
  otp: ["pending"],
  pending: ["otp"],
  success: ["pending", "otp"],
  failed: ["pending", "otp"],
  reversed: ["pending", "otp", "success"],
} as const;

/**
 * Moves Fowlex's withdrawal to Paystack's answer, once, with the platform wallet in the same
 * transaction: sent settles the hold (and books any difference between the fee held and Paystack's
 * under the same reference); failed releases it; returned reverses what left.
 */
export async function settleOwn(
  reference: string,
  status: keyof typeof FROM,
  { feeKobo, transferId, failure = "" }: { feeKobo?: number; transferId?: string | null; failure?: string },
) {
  return withTransaction(async (session) => {
    const w = await PlatformWithdrawalModel.findOneAndUpdate(
      { reference, status: { $in: FROM[status] } },
      {
        $set: {
          status,
          ...(status === "success" && { settledAt: new Date(), ...(feeKobo && { feeKobo }) }),
          ...((status === "failed" || status === "reversed") && { failure, settledAt: new Date() }),
        },
      },
      { session, returnDocument: "before" },
    ).lean<PlatformWithdrawalDoc>();
    if (!w) return null;
    if (status === "success") {
      await settle(w.walletTxId, { paystack: { reference, transferId: transferId ?? null }, session });
      const extra = (feeKobo || (w.feeKobo as number)) - (w.feeKobo as number);
      if (extra) {
        const leg = {
          currency: PAYSTACK_REGION.currency,
          amount: Math.abs(extra),
          category: "fee" as const,
          purpose: "Paystack's fee on Fowlex's withdrawal, as charged",
          paystack: { reference },
        };
        const platform = await platformWallet(PAYSTACK_REGION, { mode: w.mode as "live" | "test", session });
        const booking = { reference: `${reference}:fee`, session };
        if (extra > 0) await debit(platform, leg, booking);
        else await credit(platform, leg, booking);
      }
    } else if (status === "failed") await release(w.walletTxId, { failure: failure.slice(0, 300), session });
    else if (status === "reversed") {
      if (w.status !== "success") await release(w.walletTxId, { failure: failure.slice(0, 300), session });
      else {
        const lines = await WalletTransactionModel.find({
          "paystack.reference": reference,
          ownerType: "platform",
          status: "success",
        })
          .setOptions(ALL_BUSINESSES)
          .session(session)
          .lean<WalletTransactionDoc[]>();
        for (const line of lines) await reverse(line._id, { purpose: "Returned: Fowlex's own withdrawal", session });
      }
    }
    return w;
  });
}

/** Asks Paystack where Fowlex's withdrawal stands and settles it to match. Null for another reference. */
export async function syncOwnWithdrawal(reference: string, now = new Date()) {
  await connectDb();
  const w = await PlatformWithdrawalModel.findOne({ reference }).lean<PlatformWithdrawalDoc>();
  if (!w) return null;
  if (w.status === "failed" || w.status === "reversed") return w;
  const found = await verifyTransfer(reference);
  if (!found) {
    if (w.status === "pending" && now.getTime() - (w.sentAt ?? w.createdAt).getTime() > 2 * 60_000)
      await settleOwn(reference, "failed", { failure: "The transfer never reached Paystack. Nothing was sent." });
  } else if (found.status === "success")
    await settleOwn(reference, "success", { feeKobo: found.feeKobo, transferId: found.transferId });
  else if (["failed", "abandoned", "rejected"].includes(found.status))
    await settleOwn(reference, "failed", { failure: "The bank didn't accept the transfer." });
  else if (found.status === "reversed") await settleOwn(reference, "reversed", { failure: "The bank sent it back." });
  else if (found.status === "otp") await settleOwn(reference, "otp", {});
  return PlatformWithdrawalModel.findOne({ reference }).lean<PlatformWithdrawalDoc>();
}

/** For the settle pass: Fowlex's withdrawals still on their way past 2 minutes are asked of Paystack. */
export async function settleWaitingOwn(now = new Date()) {
  await connectDb();
  const waiting = await PlatformWithdrawalModel.find(
    { status: { $in: ["pending", "otp"] }, createdAt: { $lte: new Date(now.getTime() - 2 * 60_000) } },
    { reference: 1, status: 1 },
  ).lean();
  let moved = 0;
  for (const w of waiting) {
    const after = await syncOwnWithdrawal(w.reference, now).catch((error) => {
      console.error("[own withdrawal] checking", w.reference, error);
      return null;
    });
    if (after && after.status !== w.status) moved++;
  }
  return moved;
}
