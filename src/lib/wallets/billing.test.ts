import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { postBillingPayment, postBillingPayments } from "./billing";
import { platformWallet } from "./service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { startCheckout } from "@/lib/billing/checkout";
import { settleBillingPayment } from "@/lib/billing/payments";
import { runBilling } from "@/lib/billing/renewals";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { withFee } from "@/lib/paystack/fees";
import { BillingInvoiceModel } from "@/models/billing-invoice";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { ExpenseModel } from "@/models/expense";
import { SubscriptionModel } from "@/models/subscription";
import { WalletModel } from "@/models/wallet";
import { WalletTransactionModel } from "@/models/wallet-transaction";
import { actor, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { mockPaystack } from "@/test/paystack";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();

const APP = "https://app.fowlex.com";
const NG = { countryCode: "NG", currency: "NGN" };
const NOW = new Date("2027-01-15T09:00:00Z");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
beforeEach(() => plansMigration.up({ dryRun: false, log: () => {} }));

const platformBalance = async () => (await platformWallet(NG)).balance;
const ada = actor();
const bob = actor();

/** A payment to Fowlex as billing records it, paid. */
const paid = (fields: Record<string, unknown> = {}) =>
  BillingPaymentModel.create({
    businessId: ada.businessId,
    reference: `bill_${new Types.ObjectId()}`,
    kind: "subscription",
    status: "success",
    channel: "card",
    amountKobo: 2_500_000,
    feeKobo: 47_500,
    paidAt: NOW,
    ...fields,
  });

describe("posting Fowlex's subscription income to the platform wallet", () => {
  it("credits what Paystack keeps when a checkout is paid, once, however often it's settled", async () => {
    mockPaystack({ paidAt: NOW.toISOString() });
    const owner = actor({ email: "new@f.com" });
    await seatMember(owner);
    await BusinessModel.updateOne({ _id: owner.businessId }, { name: "Harbour Birds" });
    const { reference } = await startCheckout(owner, { plan: "starter", interval: "monthly", farms: 1 }, APP);
    await settleBillingPayment(reference!, NOW);
    await settleBillingPayment(reference!, NOW);
    const payment = (await BillingPaymentModel.findOne({ reference }).setOptions(ALL_BUSINESSES).lean())!;
    expect(payment.postedAt).toEqual(NOW);
    const lines = await WalletTransactionModel.find({ reference }).setOptions(ALL_BUSINESSES).lean();
    // Paystack's fee on it (the mock's ₦50) is what Paystack kept back.
    expect(lines).toEqual([
      expect.objectContaining({
        ownerType: "platform",
        direction: "credit",
        category: "subscription",
        amount: payment.amountKobo,
        charge: 5_000,
        balanceAfter: payment.amountKobo - 5_000,
        purpose: "Subscription from Harbour Birds",
      }),
    ]);
    // Only the platform wallet moved: the business paid by card, not from its wallet.
    expect((await WalletModel.findOne({ businessId: owner.businessId }).lean())?.balance ?? 0).toBe(0);
    expect(await postBillingPayment(payment._id)).toBe(false);
  });

  it("a checkout with Paystack's fee passed on to the owner: settled, invoiced at the price, the platform gains the price", async () => {
    let price = 0;
    // Paystack's "pass charges to customer": it charges the price plus its fee, and says so.
    mockPaystack({
      paidAt: NOW.toISOString(),
      verify: () => ({ amount: withFee(price, NG), requested_amount: price, fees: withFee(price, NG) - price }),
    });
    const owner = actor({ email: "new@f.com" });
    await seatMember(owner);
    const { reference } = await startCheckout(owner, { plan: "starter", interval: "monthly", farms: 1 }, APP);
    const pending = (await BillingPaymentModel.findOne({ reference }).setOptions(ALL_BUSINESSES).lean())!;
    price = pending.amountKobo;
    expect(price).toBeGreaterThan(0);
    const gross = withFee(price, NG);
    // More than the price came in: it's Paystack's fee, never an overpayment or a payment left waiting.
    expect(await settleBillingPayment(reference!, NOW)).toBe("success");
    const payment = (await BillingPaymentModel.findOne({ reference }).setOptions(ALL_BUSINESSES).lean())!;
    expect(payment).toMatchObject({ status: "success", amountKobo: price, paidKobo: gross, feeKobo: gross - price });
    expect((await SubscriptionModel.findOne({ businessId: owner.businessId }).lean())!.status).toBe("active");
    // The invoice is the subscription's price.
    const invoice = (await BillingInvoiceModel.findOne({ paymentId: payment._id }).setOptions(ALL_BUSINESSES).lean())!;
    expect(invoice.totalKobo).toBe(price);
    // The platform wallet gains what Paystack kept of what it charged: the price, to the kobo.
    const [line] = await WalletTransactionModel.find({ reference }).setOptions(ALL_BUSINESSES).lean();
    expect(line).toMatchObject({
      amount: gross,
      charge: gross - price,
      balanceAfter: price,
      details: { feeFrom: "paystack" },
    });
    // The owner's books: what left its bank, the price and Paystack's fee.
    const expense = (await ExpenseModel.findOne({
      businessId: owner.businessId,
      "source.kind": "subscription",
    }).lean())!;
    expect(expense.amountKobo).toBe(gross);
    expect(expense.description).toContain("with Paystack's fee of");
  });

  it("works out a passed-on fee Paystack didn't report from what was paid beyond the price", async () => {
    const p = await paid({ amountKobo: 2_500_000, paidKobo: 2_548_224, feeKobo: null });
    expect(await postBillingPayment(p._id, NOW)).toBe(true);
    expect(await platformBalance()).toBe(2_500_000);
  });

  it("works Paystack's fee out by its schedule when Paystack didn't say", async () => {
    const p = await paid({ amountKobo: 2_500_000, feeKobo: null });
    expect(await postBillingPayment(p._id, NOW)).toBe(true);
    // ₦25,000: 1.5% + ₦100 = ₦475, so ₦24,525 stays.
    expect(await platformBalance()).toBe(2_452_500);
    const [line] = await WalletTransactionModel.find({ reference: p.reference }).setOptions(ALL_BUSINESSES).lean();
    expect(line).toMatchObject({ charge: 47_500, details: { feeFrom: "schedule" } });
  });

  it("posts nothing for ₦0 deal periods, card checks, failures or what's posted already", async () => {
    const skipped = await Promise.all([
      paid({ amountKobo: 0, channel: "deal" }),
      paid({ channel: "deal", amountKobo: 100 }),
      paid({ kind: "card_check", amountKobo: 5_000 }),
      paid({ status: "failed" }),
      paid({ postedAt: NOW }),
    ]);
    for (const p of skipped) expect(await postBillingPayment(p._id)).toBe(false);
    expect(await postBillingPayment(new Types.ObjectId())).toBe(false);
    expect(await postBillingPayments(NOW)).toBe(0);
    expect(await platformBalance()).toBe(0);
  });

  it("is caught up by the daily billing run when posting failed after the payment", async () => {
    const a = await paid();
    const b = await paid({ amountKobo: 1_000_000, feeKobo: 25_000 });
    // Posting a payment of a business Fowlex has no money rules for fails, alone.
    const stray = await paid({ businessId: bob.businessId });
    await BusinessModel.collection.updateOne(
      { _id: new Types.ObjectId(bob.businessId) },
      { $set: { currency: "USD" } },
    );
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await runBilling(NOW, APP);
    expect(result.posted).toBe(2);
    expect(errors).toHaveBeenCalledWith("[wallets] posting a billing payment", String(stray._id), expect.anything());
    expect(await platformBalance()).toBe(2_500_000 - 47_500 + 1_000_000 - 25_000);
    for (const p of [a, b])
      expect((await BillingPaymentModel.findById(p._id).setOptions(ALL_BUSINESSES).lean())?.postedAt).toEqual(NOW);
    expect((await runBilling(NOW, APP)).posted).toBe(0);
  });

  it("caps the fee at the amount, and never posts one payment twice when two posts race", async () => {
    const p = await paid({ amountKobo: 1_000, feeKobo: 5_000 });
    const results = await Promise.all([postBillingPayment(p._id, NOW), postBillingPayment(p._id, NOW)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await platformBalance()).toBe(0);
    expect(await WalletTransactionModel.countDocuments({ reference: p.reference }).setOptions(ALL_BUSINESSES)).toBe(1);
  });
});
