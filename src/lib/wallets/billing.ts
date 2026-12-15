import "server-only";

import { Types } from "mongoose";

import { credit } from "./ledger";
import { platformWallet } from "./service";
import { connectDb, withTransaction } from "@/lib/db";
import { regionOfBusiness } from "@/lib/money/region";
import { paymentFee } from "@/lib/paystack/fees";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { type BillingPayment, BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";

type PaymentDoc = BillingPayment & { _id: Types.ObjectId };

/** A payment that's Fowlex's income: a paid subscription with money in it (not a ₦0 deal period, not a card check). */
const POSTABLE = {
  kind: "subscription",
  status: "success",
  amountKobo: { $gt: 0 },
  channel: { $ne: "deal" },
  postedAt: null,
} as const;

/**
 * Posts one of Fowlex's own payments (a business paying its subscription through Paystack) to the
 * platform wallet, once: a credit of what Paystack keeps of it (what was paid, with Paystack's fee
 * when it was passed on to the owner, less Paystack's fee: the fee Paystack reported, else what was
 * paid beyond the price, else worked out by its schedule), claimed by setting `postedAt` in the
 * same transaction. Only the platform wallet moves: the business paid from its card or bank, not
 * from its wallet, so the whole of it is Fowlex's. True when this call posted it.
 */
export async function postBillingPayment(paymentId: unknown, now = new Date()) {
  await connectDb();
  const payment = await BillingPaymentModel.findOne({ _id: String(paymentId), ...POSTABLE })
    .setOptions(ALL_BUSINESSES)
    .lean<PaymentDoc>();
  if (!payment) return false;
  const region = await regionOfBusiness(payment.businessId);
  const platform = await platformWallet(region);
  const paid = Math.max(payment.paidKobo ?? 0, payment.amountKobo);
  const passedOn = paid - payment.amountKobo;
  const fee = Math.min(payment.feeKobo ?? (passedOn || paymentFee(payment.amountKobo, region)), paid);
  const business = await BusinessModel.findOne({ _id: payment.businessId }, { name: 1 }).lean();
  return withTransaction(async (session) => {
    const claimed = await BillingPaymentModel.updateOne(
      { _id: payment._id, businessId: payment.businessId, postedAt: null },
      { $set: { postedAt: now } },
      { session },
    );
    if (!claimed.modifiedCount) return false;
    await credit(
      platform,
      {
        currency: region.currency,
        amount: paid,
        charge: fee,
        category: "subscription",
        purpose: `Subscription from ${business?.name ?? "a business"}`,
        counterparty: { name: business?.name ?? "", businessId: payment.businessId },
        paystack: { reference: payment.reference },
        details: { billingPaymentId: String(payment._id), feeFrom: payment.feeKobo == null ? "schedule" : "paystack" },
      },
      { reference: payment.reference, session },
    );
    return true;
  });
}

/**
 * Posts every successful subscription payment not posted yet: for the daily billing run, so one
 * whose posting failed after it was paid is never left out. Never throws; returns how many it posted.
 */
export async function postBillingPayments(now = new Date()) {
  await connectDb();
  const waiting = await asPlatform(() =>
    BillingPaymentModel.find(POSTABLE, { _id: 1 }).sort({ paidAt: 1, _id: 1 }).limit(500).lean(),
  );
  let posted = 0;
  for (const { _id } of waiting) {
    try {
      if (await postBillingPayment(_id, now)) posted++;
    } catch (error) {
      console.error("[wallets] posting a billing payment", String(_id), error);
    }
  }
  return posted;
}
