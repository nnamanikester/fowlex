import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { postBillingPayment } from "./billing";
import { credit, debit, hold, post, settle } from "./ledger";
import { position } from "./platform";
import { businessWallet, platformWallet } from "./service";
import { withTransaction } from "@/lib/db";
import { paymentFee, transferFee } from "@/lib/paystack/fees";
import { inBusiness } from "@/lib/tenancy/context";
import { BillingPaymentModel } from "@/models/billing-payment";
import { actor } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const NG = { countryCode: "NG", currency: "NGN" };
const N = (naira: number) => naira * 100;
const farm = actor();
const payer = actor();

/**
 * The three flows of the plan's check, through ledger postings (5.6–5.8 build them for real), with
 * Paystack's own balance kept alongside as Paystack would: what lands, less its fee; what leaves,
 * plus its fee. `fowlex` is Fowlex's own charge on each, on top of Paystack's.
 */
async function threeFlows({ fowlex = { payment: 0, withdrawal: 0 } } = {}) {
  let paystack = 0;
  const platform = await platformWallet(NG);
  const wallet = await businessWallet(farm.businessId);

  // A customer pays a ₦50,000 invoice into Paystack: Paystack keeps ₦49,150.
  const invoice = N(50_000);
  const invoiceFee = paymentFee(invoice, NG);
  paystack += invoice - invoiceFee;
  await post({
    reference: "pay_INV-1",
    legs: [
      {
        wallet: platform,
        currency: "NGN",
        direction: "credit",
        amount: invoice,
        charge: invoiceFee,
        category: "payment",
      },
      {
        wallet,
        currency: "NGN",
        direction: "credit",
        amount: invoice,
        charge: invoiceFee + fowlex.payment,
        category: "payment",
      },
    ],
  });

  // Another business pays its ₦25,000 subscription by card: Paystack keeps ₦24,525.
  const subscription = N(25_000);
  const subscriptionFee = paymentFee(subscription, NG);
  paystack += subscription - subscriptionFee;
  const bill = await BillingPaymentModel.create({
    businessId: payer.businessId,
    reference: "bill_1",
    status: "success",
    channel: "card",
    amountKobo: subscription,
    feeKobo: subscriptionFee,
    paidAt: new Date(),
  });
  expect(await postBillingPayment(bill._id)).toBe(true);

  // The farm withdraws ₦10,000: held first, then gone when Paystack confirms (₦25 fee).
  const withdrawal = N(10_000);
  const withdrawalFee = transferFee(withdrawal, NG);
  const held = await inBusiness(farm.businessId, () =>
    hold(
      wallet,
      { currency: "NGN", amount: withdrawal, charge: fowlex.withdrawal, category: "withdrawal" },
      { reference: "wd_1", actor: { type: "user", id: farm.id, name: "Ada" } },
    ),
  );
  expect((await position(NG)).inFlight).toBe(withdrawal + fowlex.withdrawal);
  paystack -= withdrawal + withdrawalFee;
  await withTransaction(async (session) => {
    await settle(held._id, { session, paystack: { transferCode: "TRF_1" } });
    await debit(
      platform,
      { currency: "NGN", amount: withdrawal, charge: withdrawalFee, category: "withdrawal" },
      { reference: "wd_1", session },
    );
  });
  return { paystack, subscriptionKept: subscription - subscriptionFee, withdrawalFee };
}

describe("Fowlex's position", () => {
  it("has the platform wallet equal Paystack's balance, and ours the subscription Paystack kept", async () => {
    const { paystack, subscriptionKept } = await threeFlows();
    expect(subscriptionKept).toBe(N(24_525));
    const now = await position(NG);
    expect(now).toEqual({
      countryCode: "NG",
      currency: "NGN",
      mode: "test",
      platform: paystack,
      held: N(49_150 - 10_000),
      ours: subscriptionKept - N(25),
      inFlight: 0,
      businessWallets: 1,
    });
    expect(now.platform).toBe(N(49_150 + 24_525 - 10_025));
  });

  it("counts Fowlex's charges as ours, less any Paystack fee it didn't pass on", async () => {
    const fowlex = { payment: N(500), withdrawal: N(20) };
    const { paystack, subscriptionKept, withdrawalFee } = await threeFlows({ fowlex });
    const now = await position(NG);
    expect(now.platform).toBe(paystack);
    // ₦500 on the payment, ₦20 on the withdrawal against Paystack's ₦25: ₦5 short.
    expect(now.ours).toBe(subscriptionKept + fowlex.payment + fowlex.withdrawal - withdrawalFee);
    expect(now.held).toBe(N(50_000 - 850 - 500 - 10_000 - 20));
  });

  it("shows a loss as it is, and keeps live and test apart", async () => {
    const wallet = await businessWallet(farm.businessId, { mode: "live" });
    // Money a business is owed with nothing in Paystack for it (a correction): Fowlex is down.
    await credit(
      wallet,
      { currency: "NGN", amount: N(1_000), category: "adjustment" },
      { reference: `adj_${new Types.ObjectId()}` },
    );
    expect(await position(NG, "live")).toMatchObject({ platform: 0, held: N(1_000), ours: -N(1_000) });
    expect(await position(NG, "test")).toMatchObject({ platform: 0, held: 0, ours: 0, businessWallets: 0 });
  });
});
