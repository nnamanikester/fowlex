import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { listPayments, recordPayment } from "./service";
import { createBatch } from "@/lib/batches/service";
import { checkoutByLink, payLinkToken, payPage, transferByLink } from "@/lib/collections/service";
import { createCustomer } from "@/lib/customers/service";
import { outbox } from "@/lib/email";
import { createHouse } from "@/lib/houses/service";
import { getInvoice, sendInvoice } from "@/lib/invoices/service";
import { sendOverdueReminders } from "@/lib/invoices/reminders";
import { resetSimulator } from "@/lib/paystack/simulator";
import { createPlan } from "@/lib/plans/service";
import { portalHome } from "@/lib/portal/service";
import { quickSale } from "@/lib/sales/quick";
import { BusinessModel } from "@/models/business";
import { CustomerModel } from "@/models/customer";
import { SettingsModel } from "@/models/settings";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();
beforeEach(() => {
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
  resetSimulator();
  outbox().length = 0;
});
afterEach(() => vi.unstubAllEnvs());

const TODAY = "2026-11-28";
const ORIGIN = "https://app.fowlex.com";
const N = (naira: number) => naira * 100;
const PLAN = {
  monthlyKobo: N(25_000),
  yearlyKobo: N(250_000),
  limits: { team: 5, houses: 10, active_batches: 10 },
  farmsIncluded: 1,
  extraFarmKobo: null,
};
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string }) => ({ status: e.status, code: e.code }),
  );

let plans = 0;

/** A new business on a plan without online payments, its bank account in Settings, and a ₦50,000 bill. */
async function manualFarm({ online = false, bank = true } = {}) {
  const plan = await createPlan({
    ...PLAN,
    name: `${online ? "Growth" : "Starter"} ${++plans}`,
    features: online ? ["online_payments"] : [],
    isDefault: true,
  });
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  await BusinessModel.updateOne({ _id: owner.businessId }, { $set: { planId: plan.id, name: "Green Acres" } });
  if (bank)
    await SettingsModel.updateOne(
      { businessId: owner.businessId },
      { $set: { bankName: "Guaranty Trust Bank", accountNumber: "0123456789", accountName: "Green Acres Ltd" } },
      { upsert: true },
    );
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
  const customer = await createCustomer(owner, {
    name: "The Grill",
    type: "lounge",
    phone: "08031234567",
    email: "pay@grill.ng",
  });
  const { invoice } = await quickSale(
    owner,
    { birds: 10, pricing: "perBird", priceKobo: N(5_000), paidBy: "later", phone: "0803 123 4567" },
    TODAY,
  );
  return { owner, invoice, customer };
}

describe("manual payments by default", () => {
  it("a new business with online payments off invoices, records a transfer, and its customer sees its bank account, not Pay now", async () => {
    const { owner, invoice } = await manualFarm();

    // The invoice goes out with the farm's bank account and no Pay now.
    await sendInvoice(owner, invoice.id, ORIGIN, TODAY);
    const [mail] = outbox();
    expect(mail.text).not.toMatch(/Pay ₦[\d,.]+ now/);
    expect(mail.text).toContain("Pay by bank transfer");
    expect(mail.text).toContain(
      `Green Acres Ltd, Guaranty Trust Bank **0123456789**, with ${invoice.number} as the reference.`.replace(
        /\*\*/g,
        "",
      ),
    );

    // The customer's page for it: the bill, the bank account, nothing to pay online.
    const token = await payLinkToken(owner.businessId, invoice.id);
    expect(await payPage(token)).toMatchObject({
      online: false,
      balanceKobo: N(50_000),
      bank: { bankName: "Guaranty Trust Bank", accountNumber: "0123456789", accountName: "Green Acres Ltd" },
    });
    expect(await refusal(checkoutByLink(token, ORIGIN))).toMatchObject({ status: 403, code: "feature_locked" });
    expect(await refusal(transferByLink(token))).toMatchObject({ status: 403, code: "feature_locked" });

    // They transfer; the farm records it by hand.
    const paid = await recordPayment(
      owner,
      invoice.id,
      { amountKobo: N(50_000), method: "bank-transfer", reference: "GTB 0042" },
      TODAY,
    );
    expect(paid).toMatchObject({ method: "bank-transfer", amountKobo: N(50_000) });
    expect(await getInvoice(owner.businessId, invoice.id, TODAY)).toMatchObject({ status: "paid" });
    expect((await payPage(token))!.balanceKobo).toBe(0);
    expect(outbox().find((m) => /Payment received/.test(m.subject))?.text).toContain("Bank transfer");
  });

  it("a business whose plan has online payments but chose to record them by hand shows its bank account, not Pay now", async () => {
    const { owner, invoice } = await manualFarm({ online: true });
    await SettingsModel.updateOne({ businessId: owner.businessId }, { $set: { paymentChoice: "manual" } });
    await sendInvoice(owner, invoice.id, ORIGIN, TODAY);
    expect(outbox()[0].text).not.toMatch(/Pay ₦[\d,.]+ now/);
    expect(outbox()[0].text).toContain("Pay by bank transfer");
    const token = await payLinkToken(owner.businessId, invoice.id);
    expect(await payPage(token)).toMatchObject({ online: false });
    outbox().length = 0;
    await sendOverdueReminders(ORIGIN, "2026-12-30");
    expect(outbox()[0].text).not.toMatch(/Pay ₦[\d,.]+ now/);

    // Online again (Settings → Payments): Pay now is back.
    await SettingsModel.updateOne({ businessId: owner.businessId }, { $set: { paymentChoice: "online" } });
    expect(await payPage(token)).toMatchObject({ online: true });
  });

  it("takes cash and POS by hand too", async () => {
    const { owner, invoice } = await manualFarm();
    await recordPayment(owner, invoice.id, { amountKobo: N(20_000), method: "pos" }, TODAY);
    await recordPayment(owner, invoice.id, { amountKobo: N(30_000), method: "cash" }, TODAY);
    expect((await listPayments(owner.businessId, { invoiceId: invoice.id })).map((p) => p.method).sort()).toEqual([
      "cash",
      "pos",
    ]);
  });

  it("the portal shows the bank account; with no account set, the customer is told to pay as usual", async () => {
    const { owner, customer } = await manualFarm();
    const login = actor({ role: "customer", farmId: owner.farmId, email: "pay@grill.ng" });
    await CustomerModel.updateOne({ _id: customer.id }, { $set: { userId: login.id } });
    expect((await portalHome(login, TODAY)).farm.bank).toEqual({
      bankName: "Guaranty Trust Bank",
      accountNumber: "0123456789",
      accountName: "Green Acres Ltd",
    });
    const bare = await manualFarm({ bank: false });
    expect((await payPage(await payLinkToken(bare.owner.businessId, bare.invoice.id)))!.bank).toBeNull();
  });

  it("overdue reminders carry the bank account, not Pay now", async () => {
    const offline = await manualFarm();
    await sendInvoice(offline.owner, offline.invoice.id, ORIGIN, TODAY);
    outbox().length = 0;
    await sendOverdueReminders(ORIGIN, "2026-12-30");
    const [reminder] = outbox();
    expect(reminder.text).not.toMatch(/Pay ₦[\d,.]+ now/);
    expect(reminder.text).toContain("Pay by bank transfer");
  });
});
