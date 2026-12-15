import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checkTopUp, settleDeposit, settleWaitingDeposits, startTopUp, TOP_UP_MIN, WEBHOOK_GRACE_MS } from "./deposits";
import { settleWallets } from "./jobs";
import { position } from "./platform";
import { businessWallet } from "./service";
import { GET as cron } from "@/app/api/cron/wallets/route";
import { createBatch } from "@/lib/batches/service";
import { checkByLink, checkoutByLink, payLinkToken, payPage, transferByLink } from "@/lib/collections/service";
import { createCustomer } from "@/lib/customers/service";
import { outbox } from "@/lib/email";
import { createHouse } from "@/lib/houses/service";
import { voidInvoice } from "@/lib/invoices/service";
import { createPlan } from "@/lib/plans/service";
import { withFee } from "@/lib/paystack/fees";
import { chargeFee, configureSimulator, payCharge, resetSimulator } from "@/lib/paystack/simulator";
import { handleWebhook } from "@/lib/paystack/webhook";
import { quickSale } from "@/lib/sales/quick";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { CollectionModel } from "@/models/collection";
import { ExpenseModel } from "@/models/expense";
import { InvoiceModel } from "@/models/invoice";
import { PaymentModel } from "@/models/payment";
import { PlatformSettingsModel } from "@/models/platform-settings";
import { WalletTransactionModel } from "@/models/wallet-transaction";
import { actor, seatActors } from "@/test/actors";
import { feesPaidBy } from "@/test/money";
import { setupTestDb } from "@/test/db";

setupTestDb();
beforeEach(() => {
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
  resetSimulator();
  outbox().length = 0;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const TODAY = "2026-11-28";
const ORIGIN = "https://app.fowlex.com";
const NG = { countryCode: "NG", currency: "NGN" };
const N = (naira: number) => naira * 100;
const later = (ms: number) => new Date(Date.now() + ms);
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string }) => ({ status: e.status, code: e.code }),
  );
/** ₦50,000 with Paystack's fee on top, as its formula asks: ₦50,862.95. */
const ASKED = withFee(N(50_000), NG);
const linesOf = (reference: string) =>
  WalletTransactionModel.find({ reference }).setOptions(ALL_BUSINESSES).sort({ ownerType: -1 }).lean();

/** A farm with an unpaid ₦50,000 invoice (10 birds at ₦5,000) to a customer with an email. */
async function bill(name = "Fowlex Farms") {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  await BusinessModel.updateOne({ _id: owner.businessId }, { name });
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: "2026-10-15",
      breed: "Ross 308",
      delivered: 100,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
    },
    { confirm: true },
    TODAY,
  );
  await createCustomer(owner, { name: "The Grill", type: "lounge", phone: "08031234567", email: "pay@grill.ng" });
  const { invoice } = await quickSale(
    owner,
    { birds: 10, pricing: "perBird", priceKobo: N(5_000), paidBy: "later", phone: "0803 123 4567" },
    TODAY,
  );
  return { owner, invoice, token: await payLinkToken(owner.businessId, invoice.id) };
}

describe("money in", () => {
  it("a ₦50,000 test payment credits only that business's wallet, with the right net, and the invoice in the same go", async () => {
    const ours = await bill();
    const theirs = await bill("Another Farm");
    const account = await transferByLink(ours.token);
    // The customer pays Paystack's fee on top (Fowlex's Paystack passes it on): the account asks
    // the bill and the fee, as Paystack's own formula works it out.
    expect(ASKED).toBe(5_086_295);
    expect(account).toMatchObject({ amountKobo: ASKED, invoiceKobo: N(50_000), chargeKobo: ASKED - N(50_000) });
    expect(account.charges).toMatchObject({ feePaidBy: "customer", total: ASKED, net: N(50_000) });
    // Saved with the business and its wallet before the customer saw the account.
    const saved = (await CollectionModel.findById(account.id).lean())!;
    expect(String(saved.walletId)).toBe(String((await businessWallet(ours.owner.businessId))._id));
    expect(saved.feePaidBy).toBe("customer");

    payCharge(account.reference);
    expect(
      await handleWebhook({ event: "charge.success", data: { reference: account.reference, status: "success" } }),
    ).toBe("handled");

    // The farm's wallet gets the bill; the platform what Paystack kept of what was paid (its fee on
    // a transfer of ₦50,862.95 is ₦862.94, a kobo short of the estimate: that kobo is Fowlex's).
    const fee = chargeFee(ASKED);
    expect(fee).toBe(86_294);
    expect((await businessWallet(ours.owner.businessId)).balance).toBe(N(50_000));
    expect((await businessWallet(theirs.owner.businessId)).balance).toBe(0);
    expect(await position(NG)).toMatchObject({ platform: ASKED - fee, held: N(50_000), ours: 1 });
    const lines = await linesOf(account.reference);
    expect(lines.map((l) => [l.ownerType, l.category, l.amount, l.charge, l.status])).toEqual([
      ["platform", "payment", ASKED, fee, "success"],
      ["business", "payment", N(50_000), 0, "success"],
    ]);
    expect(lines[1]).toMatchObject({
      purpose: `Payment for ${ours.invoice.number} from The Grill`,
      details: { collectionId: account.id, invoiceId: ours.invoice.id, feeFrom: "paystack" },
    });
    // The invoice is paid by the same settlement, and the payment is linked to it.
    const invoice = (await InvoiceModel.findById(ours.invoice.id).lean())!;
    expect(invoice.paidKobo).toBe(N(50_000));
    const payment = (await PaymentModel.findOne({ invoiceId: ours.invoice.id }).lean())!;
    expect(lines[1].details).toMatchObject({ paymentId: String(payment._id) });
    expect((await CollectionModel.findById(account.id).lean())!.paymentId).toEqual(payment._id);
    // The receipt went once the money was in, saying the customer paid Paystack's fee on top.
    const receipts = outbox().filter((m) => m.to === "pay@grill.ng" && /Payment received/.test(m.subject));
    expect(receipts).toHaveLength(1);
    expect(receipts[0].text).toContain("Paid: ₦50,000.00");
    expect(receipts[0].text).toContain("Paystack's fee, paid by you on top: ₦862.95");
    expect(receipts[0].text).toContain("You paid in all: ₦50,862.95");
    expect(receipts[0].text).toContain("Fowlex Farms receives: ₦50,000.00");
    // Nothing for the farm to carry: no bank charge.
    expect(
      await ExpenseModel.countDocuments({ businessId: ours.owner.businessId, "source.kind": "collection-fee" }),
    ).toBe(0);
  });

  it("by checkout, Paystack adds its fee itself: the invoice and the wallet get the bill, the platform what Paystack kept", async () => {
    const { owner, token, invoice } = await bill();
    await checkoutByLink(token, ORIGIN);
    const checkout = (await CollectionModel.findOne({ invoiceId: invoice.id, kind: "checkout" }).lean())!;
    // Paystack is asked the bill: its checkout adds the fee.
    expect(checkout).toMatchObject({ amountKobo: N(50_000), invoiceKobo: N(50_000), feePaidBy: "customer" });
    payCharge(checkout.reference);
    await settleDeposit(checkout.reference);
    expect((await CollectionModel.findById(checkout._id).lean())!).toMatchObject({
      status: "paid",
      paidKobo: ASKED,
      feeKobo: ASKED - N(50_000),
    });
    expect((await InvoiceModel.findById(invoice.id).lean())!.paidKobo).toBe(N(50_000));
    expect((await PaymentModel.findOne({ invoiceId: invoice.id }).lean())!.amountKobo).toBe(N(50_000));
    expect((await businessWallet(owner.businessId)).balance).toBe(N(50_000));
    expect(await position(NG)).toMatchObject({ platform: N(50_000), held: N(50_000), ours: 0 });
  });

  it("settles by who was asked to pay the fee then, whatever the setting is when the money comes", async () => {
    const { owner, token, invoice } = await bill();
    const account = await transferByLink(token);
    await feesPaidBy("business");
    // A new account asks only the bill now…
    await CollectionModel.updateOne({ _id: account.id }, { $set: { expiresAt: new Date(Date.now() - 1) } });
    expect((await transferByLink(token)).amountKobo).toBe(N(50_000));
    // …but the first, asked with the fee on top, still settles that way.
    payCharge(account.reference);
    await settleDeposit(account.reference);
    expect((await businessWallet(owner.businessId)).balance).toBe(N(50_000));
    expect((await InvoiceModel.findById(invoice.id).lean())!.paidKobo).toBe(N(50_000));
  });

  it("the same webhook twice, and a check racing it, credit once", async () => {
    const { owner, token } = await bill();
    // The business carrying Paystack's fee (the setting turned that way): it's its bank charge.
    await feesPaidBy("business");
    const account = await transferByLink(token);
    payCharge(account.reference);
    const event = { event: "charge.success", data: { reference: account.reference, status: "success" } };
    expect(await handleWebhook(event)).toBe("handled");
    expect(await handleWebhook(event)).toBe("duplicate");
    // A different status on the same reference is a new event, and finds it settled.
    expect(await handleWebhook({ ...event, data: { ...event.data, status: "complete" } })).toBe("handled");
    expect(await settleDeposit(account.reference)).toBe(false);
    expect((await checkByLink(token, account.id)).status).toBe("paid");
    expect((await businessWallet(owner.businessId)).balance).toBe(N(49_150));
    expect(await linesOf(account.reference)).toHaveLength(2);
    expect(await PaymentModel.countDocuments({ businessId: owner.businessId })).toBe(1);
    expect(await ExpenseModel.countDocuments({ businessId: owner.businessId, "source.kind": "collection-fee" })).toBe(
      1,
    );
  });

  it("a payment whose webhook is lost is settled by the 10-minute job", async () => {
    const { owner, token, invoice } = await bill();
    const { url } = await checkoutByLink(token, ORIGIN);
    expect(url).toContain("/dev/paystack/checkout");
    const checkout = (await CollectionModel.findOne({ invoiceId: invoice.id, kind: "checkout" }).lean())!;
    // Saved before the customer left for Paystack, with the business and wallet named.
    expect(checkout).toMatchObject({ status: "waiting", purpose: "invoice", authorizationUrl: url });
    expect(checkout.walletId).not.toBeNull();
    payCharge(checkout.reference);
    // No webhook. Within the grace the job leaves it to the webhook…
    expect(await settleWallets()).toEqual({ deposits: 0, payouts: 0, withdrawals: 0 });
    // …after it, it asks Paystack itself and settles it once.
    expect(await settleWallets(later(WEBHOOK_GRACE_MS + 1_000))).toEqual({ deposits: 1, payouts: 0, withdrawals: 0 });
    expect(await settleWallets(later(WEBHOOK_GRACE_MS + 2_000))).toEqual({ deposits: 0, payouts: 0, withdrawals: 0 });
    expect((await businessWallet(owner.businessId)).balance).toBe(N(50_000));
    expect((await payPage(token))!.balanceKobo).toBe(0);
  });

  it("settles one business's lost payments when its own pass runs, and only its own", async () => {
    const ours = await bill();
    const theirs = await bill("Another Farm");
    const a = await transferByLink(ours.token);
    const b = await transferByLink(theirs.token);
    payCharge(a.reference);
    payCharge(b.reference);
    const at = later(WEBHOOK_GRACE_MS + 1_000);
    expect(await settleWallets(at, { businessId: ours.owner.businessId })).toEqual({
      deposits: 1,
      payouts: 0,
      withdrawals: 0,
    });
    expect((await businessWallet(ours.owner.businessId)).balance).toBe(N(50_000));
    expect((await businessWallet(theirs.owner.businessId)).balance).toBe(0);
    // The daily pass picks up the rest.
    expect(await settleWallets(at)).toEqual({ deposits: 1, payouts: 0, withdrawals: 0 });
  });

  it("the cron route answers only Vercel, then runs the job", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    expect((await cron(new Request(`${ORIGIN}/api/cron/wallets`))).status).toBe(401);
    const res = await cron(new Request(`${ORIGIN}/api/cron/wallets`, { headers: { authorization: "Bearer s3cret" } }));
    expect(await res.json()).toEqual({ deposits: 0, payouts: 0, withdrawals: 0 });
  });

  it("charges the business Paystack's real fee, not the pay page's estimate, and collects Fowlex's charge for Fowlex", async () => {
    const plan = await createPlan({
      name: "Growth",
      description: "More farms.",
      monthlyKobo: N(30_000),
      yearlyKobo: N(300_000),
      farmsIncluded: 3,
      extraFarmKobo: null,
      limits: { team: 10, houses: 30, active_batches: 30 },
      features: ["online_payments"],
      trial: { on: false, days: 0, cardNeeded: false },
      public: true,
      sortOrder: 2,
      isDefault: false,
    });
    const { owner, token } = await bill();
    await BusinessModel.updateOne({ _id: owner.businessId }, { $set: { planId: plan.id } });
    // The console's schedule says Paystack takes 2% (it really takes 1.5% + ₦100), and Fowlex 1%.
    await PlatformSettingsModel.create({
      key: "platform",
      feeSchedules: [
        {
          countryCode: "NG",
          currency: "NGN",
          payment: { percentBps: 200, flatMinor: 0, flatFromMinor: 0, capMinor: null },
          feePaidBy: "business",
          fowlex: [{ planKey: "growth", payment: { percentBps: 100, flatMinor: 0 } }],
        },
      ],
    });
    const page = (await payPage(token))!;
    expect(page.charges).toMatchObject({ paystackFee: N(1_000), fowlexCharge: N(500), net: N(48_500) });
    const account = await transferByLink(token);
    payCharge(account.reference);
    await settleDeposit(account.reference);
    const real = chargeFee(N(50_000));
    expect(real).toBe(N(850));
    // Business: ₦50,000 − ₦850 (Paystack's real fee) − ₦500 (Fowlex's). Platform: ₦50,000 − ₦850.
    expect((await businessWallet(owner.businessId)).balance).toBe(N(48_650));
    expect(await position(NG)).toMatchObject({ platform: N(49_150), held: N(48_650), ours: N(500) });
    // Both are the business's bank charge, booked once.
    const [expense] = await ExpenseModel.find({ businessId: owner.businessId, "source.kind": "collection-fee" }).lean();
    expect(expense).toMatchObject({ amountKobo: N(1_350), category: "bank-charges" });
    expect(expense.description).toBe(
      `Paystack fee and Fowlex's charge for taking ${(await InvoiceModel.findOne({ businessId: owner.businessId }).lean())!.number} (₦50,000.00)`,
    );
  });

  it("the customer paying the fee: the business gets the bill less Fowlex's charge, a real fee unlike the estimate lands on Fowlex's side", async () => {
    const plan = await createPlan({
      name: "Growth",
      description: "More farms.",
      monthlyKobo: N(30_000),
      yearlyKobo: N(300_000),
      farmsIncluded: 3,
      extraFarmKobo: null,
      limits: { team: 10, houses: 30, active_batches: 30 },
      features: ["online_payments"],
      trial: { on: false, days: 0, cardNeeded: false },
      public: true,
      sortOrder: 2,
      isDefault: false,
    });
    const { owner, token, invoice } = await bill();
    await BusinessModel.updateOne({ _id: owner.businessId }, { $set: { planId: plan.id } });
    // The console's schedule says Paystack takes 2% (it really takes 1.5% + ₦100), and Fowlex 1%.
    await PlatformSettingsModel.create({
      key: "platform",
      feeSchedules: [
        {
          countryCode: "NG",
          currency: "NGN",
          payment: { percentBps: 200, flatMinor: 0, flatFromMinor: 0, capMinor: null },
          fowlex: [{ planKey: "growth", payment: { percentBps: 100, flatMinor: 0 } }],
        },
      ],
    });
    const page = (await payPage(token))!;
    // ₦50,000 ÷ 98%: the customer is asked ₦51,020.41; the farm will get ₦49,500.
    expect(page.charges).toMatchObject({
      paystackFee: 102_041,
      total: 5_102_041,
      fowlexCharge: N(500),
      net: N(49_500),
    });
    const account = await transferByLink(token);
    expect(account.amountKobo).toBe(5_102_041);
    payCharge(account.reference);
    await settleDeposit(account.reference);
    // Paystack really kept 1.5% + ₦100 of what came in: more stays with Fowlex than the estimate.
    const real = chargeFee(5_102_041);
    expect((await businessWallet(owner.businessId)).balance).toBe(N(49_500));
    expect(await position(NG)).toMatchObject({
      platform: 5_102_041 - real,
      held: N(49_500),
      ours: 5_102_041 - real - N(49_500),
    });
    const lines = await linesOf(account.reference);
    expect(lines.map((l) => [l.ownerType, l.amount, l.charge])).toEqual([
      ["platform", 5_102_041, real],
      ["business", N(50_000), N(500)],
    ]);
    // The invoice is paid by the bill, never the fee; only Fowlex's charge is the farm's bank charge.
    expect((await InvoiceModel.findById(invoice.id).lean())!.paidKobo).toBe(N(50_000));
    const [expense] = await ExpenseModel.find({ businessId: owner.businessId, "source.kind": "collection-fee" }).lean();
    expect(expense).toMatchObject({
      amountKobo: N(500),
      description: expect.stringMatching(/^Fowlex's charge for taking INV-/),
    });
  });

  it("is saved before Paystack is asked: a refusal lets it go, no answer leaves it for the job", async () => {
    const { owner, invoice, token } = await bill();
    vi.stubEnv("PAYSTACK_SIMULATE", "");
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_x");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ status: false, message: "Invalid email" }), { status: 400 })),
    );
    expect(await refusal(transferByLink(token))).toMatchObject({ status: 400, code: "transfer_refused" });
    const refused = await CollectionModel.find({ invoiceId: invoice.id }).lean();
    expect(refused.map((c) => c.status)).toEqual(["expired"]);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("timeout");
      }),
    );
    expect(await refusal(checkoutByLink(token, ORIGIN))).toMatchObject({ status: 503 });
    expect(await refusal(transferByLink(token))).toMatchObject({ status: 503 });
    const waiting = await CollectionModel.find({ invoiceId: invoice.id, status: "waiting" }).lean();
    expect(waiting.map((c) => c.kind).sort()).toEqual(["checkout", "transfer"]);
    // An account Paystack may not have made isn't shown again: the next ask makes a new one.
    vi.unstubAllGlobals();
    vi.stubEnv("PAYSTACK_SECRET_KEY", "");
    vi.stubEnv("PAYSTACK_SIMULATE", "1");
    expect((await payPage(token))!.account).toBeNull();
    // The job asks Paystack: it never heard of them, so they run out in time.
    expect(await settleWaitingDeposits(later(WEBHOOK_GRACE_MS + 1_000))).toBe(0);
    expect(await CollectionModel.countDocuments({ invoiceId: invoice.id, status: "waiting" })).toBe(2);
    expect(await settleWaitingDeposits(later(25 * 60 * 60_000))).toBe(0);
    expect(await CollectionModel.countDocuments({ invoiceId: invoice.id, status: "waiting" })).toBe(0);
    expect((await businessWallet(owner.businessId)).balance).toBe(0);
  });

  it("money that comes after the account ran out, or after the invoice was voided, is still the business's", async () => {
    const { owner, invoice, token } = await bill();
    await feesPaidBy("business");
    const account = await transferByLink(token);
    // Nothing came in time: the job lets it go.
    await settleWaitingDeposits(later(2 * 60 * 60_000));
    expect((await CollectionModel.findById(account.id).lean())!.status).toBe("expired");
    // Then the customer pays into it anyway, and the invoice was voided meanwhile.
    await voidInvoice(owner, invoice.id, "Wrong price");
    payCharge(account.reference);
    expect(
      await handleWebhook({ event: "charge.success", data: { reference: account.reference, status: "success" } }),
    ).toBe("handled");
    expect((await CollectionModel.findById(account.id).lean())!.status).toBe("paid");
    // In the wallet (to give back or keep), with no payment on the void invoice.
    expect((await businessWallet(owner.businessId)).balance).toBe(N(49_150));
    expect(await PaymentModel.countDocuments({ invoiceId: invoice.id })).toBe(0);
    expect((await linesOf(account.reference))[1].details).toMatchObject({ paymentId: null });
  });
});

describe("topping up the wallet", () => {
  it("by transfer: a one-off account asking Paystack's fee on top, the whole amount to the wallet", async () => {
    const owner = actor({ email: "ada@farm.ng" });
    await seatActors();
    const top = await startTopUp(owner, { amountKobo: N(20_000), method: "transfer" }, ORIGIN);
    const asked = withFee(N(20_000), NG);
    expect(top).toMatchObject({
      amountKobo: N(20_000),
      charges: { feePaidBy: "customer", paystackFee: asked - N(20_000), total: asked, net: N(20_000) },
    });
    expect((await CollectionModel.findById(top.id).lean())!).toMatchObject({
      amountKobo: asked,
      invoiceKobo: N(20_000),
    });
    payCharge(top.reference);
    const done = await checkTopUp(owner, top.id);
    expect(done).toMatchObject({
      status: "paid",
      charges: { total: asked, net: N(20_000), paystackFee: chargeFee(asked) },
    });
    expect((await businessWallet(owner.businessId)).balance).toBe(N(20_000));
    expect(await position(NG)).toMatchObject({ platform: asked - chargeFee(asked), held: N(20_000) });
    // Nothing for the business to carry: no bank charge.
    expect(await ExpenseModel.countDocuments({ businessId: owner.businessId, "source.kind": "collection-fee" })).toBe(
      0,
    );
  });

  it("by transfer, the business carrying the fee: a one-off account, Paystack's fee off it, booked as a deposit", async () => {
    const owner = actor({ email: "ada@farm.ng" });
    await seatActors();
    await feesPaidBy("business");
    const top = await startTopUp(owner, { amountKobo: N(20_000), method: "transfer" }, ORIGIN);
    expect(top).toMatchObject({
      method: "transfer",
      status: "waiting",
      amountKobo: N(20_000),
      bankName: "Paystack-Titan",
      charges: { paystackFee: chargeFee(N(20_000)), fowlexCharge: 0, net: N(20_000) - chargeFee(N(20_000)) },
    });
    expect(top.accountNumber).toMatch(/^\d{10}$/);
    expect((await checkTopUp(owner, top.id)).status).toBe("waiting");
    payCharge(top.reference);
    const done = await checkTopUp(owner, top.id);
    expect(done).toMatchObject({ status: "paid", charges: { net: N(20_000) - chargeFee(N(20_000)) } });
    expect((await businessWallet(owner.businessId)).balance).toBe(N(20_000) - chargeFee(N(20_000)));
    const lines = await linesOf(top.reference);
    expect(lines.map((l) => [l.ownerType, l.category, l.purpose])).toEqual([
      ["platform", "deposit", "Top-up of the wallet"],
      ["business", "deposit", "Top-up of the wallet"],
    ]);
    // Paystack's fee is the business's bank charge.
    const [fee] = await ExpenseModel.find({ businessId: owner.businessId, "source.kind": "collection-fee" }).lean();
    expect(fee.description).toBe("Paystack fee for taking a wallet top-up (₦20,000.00)");
    // Checked again: nothing more.
    expect((await checkTopUp(owner, top.id)).status).toBe("paid");
    expect((await businessWallet(owner.businessId)).balance).toBe(N(20_000) - chargeFee(N(20_000)));
  });

  it("by card: Paystack's checkout, back to Finance, settled on the webhook", async () => {
    const owner = actor({ email: "" });
    await seatActors();
    const top = await startTopUp(owner, { amountKobo: N(5_000), method: "card" }, ORIGIN);
    expect(top.method).toBe("card");
    expect(top.url).toContain("/dev/paystack/checkout");
    const saved = (await CollectionModel.findById(top.id).lean())!;
    // No email of their own: one made from the business, so Paystack can take it.
    expect(saved.email).toBe(`wallet+${owner.businessId}@fowlex.com`);
    payCharge(top.reference);
    await handleWebhook({ event: "charge.success", data: { reference: top.reference, status: "success" } });
    // Paystack's checkout added its fee on top: the whole ₦5,000 is in the wallet.
    expect((await businessWallet(owner.businessId)).balance).toBe(N(5_000));
    expect((await CollectionModel.findById(top.id).lean())!.paidKobo).toBe(withFee(N(5_000), NG));
  });

  it("by card with Paystack not passing its fee on (the Dashboard set otherwise): the business carries it", async () => {
    const owner = actor({ email: "ada@farm.ng" });
    await seatActors();
    await feesPaidBy("business");
    configureSimulator({ passFees: false });
    const top = await startTopUp(owner, { amountKobo: N(5_000), method: "card" }, ORIGIN);
    payCharge(top.reference);
    await handleWebhook({ event: "charge.success", data: { reference: top.reference, status: "success" } });
    expect((await businessWallet(owner.businessId)).balance).toBe(N(5_000) - chargeFee(N(5_000)));
    const done = await checkTopUp(owner, top.id);
    expect(done.charges).toMatchObject({ feePaidBy: "business", net: N(5_000) - chargeFee(N(5_000)) });
  });

  it("is for owners and finance, within the limits, by card or transfer", async () => {
    const owner = actor();
    const sales = actor({ role: "sales", farmId: owner.farmId });
    const finance = actor({ role: "finance", farmId: owner.farmId });
    await seatActors();
    expect(await refusal(startTopUp(sales, { amountKobo: N(5_000), method: "card" }, ORIGIN))).toMatchObject({
      status: 403,
    });
    expect(await refusal(checkTopUp(sales, "x"))).toMatchObject({ status: 403 });
    expect(await refusal(startTopUp(owner, { amountKobo: TOP_UP_MIN - 1, method: "card" }, ORIGIN))).toMatchObject({
      code: "invalid_amount",
    });
    expect(await refusal(startTopUp(owner, { amountKobo: "lots", method: "card" }, ORIGIN))).toMatchObject({
      code: "invalid_amount",
    });
    expect(await refusal(startTopUp(owner, { amountKobo: N(5_000), method: "cash" }, ORIGIN))).toMatchObject({
      code: "invalid",
    });
    expect(await refusal(checkTopUp(owner, "nope"))).toMatchObject({ status: 404 });
    expect((await startTopUp(finance, { amountKobo: N(5_000), method: "transfer" }, ORIGIN)).status).toBe("waiting");
  });

  it("a top-up Paystack refuses is let go; one the job can't check is tried again next time", async () => {
    const owner = actor({ email: "ada@farm.ng" });
    await seatActors();
    vi.stubEnv("PAYSTACK_SIMULATE", "");
    vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_x");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ status: false, message: "Bad amount" }), { status: 500 })),
    );
    expect(await refusal(startTopUp(owner, { amountKobo: N(5_000), method: "card" }, ORIGIN))).toMatchObject({
      status: 503,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ status: false, message: "Bad amount" }), { status: 400 })),
    );
    expect(await refusal(startTopUp(owner, { amountKobo: N(5_000), method: "transfer" }, ORIGIN))).toMatchObject({
      status: 400,
    });
    const made = await CollectionModel.find({ businessId: owner.businessId, purpose: "top_up" })
      .sort({ _id: 1 })
      .lean();
    expect(made.map((c) => [c.kind, c.status])).toEqual([
      ["checkout", "waiting"],
      ["transfer", "expired"],
    ]);
    // Paystack is down for the job: it says so and moves on, leaving it waiting.
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("timeout");
      }),
    );
    expect(await settleWaitingDeposits(later(WEBHOOK_GRACE_MS + 1_000))).toBe(0);
    expect(errors).toHaveBeenCalledWith("[deposits] settling", made[0].reference, expect.anything());
    expect((await CollectionModel.findById(made[0]._id).lean())!.status).toBe("waiting");
  });
});
