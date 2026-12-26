import "server-only";

import { type ClientSession, Types } from "mongoose";

import { payoutSent, payoutUndone } from "../payouts";
import { securityOf } from "../security";
import { today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import { isProviderTrouble } from "@/lib/paystack/client";
import { initiateTransfer, verifyTransfer } from "@/lib/paystack/transfers";
import { refusal } from "@/lib/payouts/service";
import { ALL_BUSINESSES, asPlatform, inBusiness } from "@/lib/tenancy/context";
import { nextSequence } from "@/models/counter";
import { ExpenseModel } from "@/models/expense";
import { WithdrawalModel, type WithdrawalStatus } from "@/models/withdrawal";
import { WithdrawalPinModel } from "@/models/withdrawal-pin";

import { giveBack, tellOutcome } from "./outcome";
import { money } from "./request";
import { frozenWhy } from "./rules";
import { type Lean, withdrawalView } from "./views";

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
