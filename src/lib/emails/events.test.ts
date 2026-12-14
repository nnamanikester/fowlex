/**
 * The emails that go out when things happen: receipts, payouts, decisions, agreed contracts,
 * overdue reminders and the month's summary.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBatch } from "@/lib/batches/service";
import { activateContract, createContract } from "@/lib/contracts/service";
import { createCustomer } from "@/lib/customers/service";
import { outbox } from "@/lib/email";
import { approveExpense, createExpense, rejectExpense } from "@/lib/expenses/service";
import { previousMonth, sendMonthlySummaries } from "@/lib/finance/monthly-email";
import { createHouse } from "@/lib/houses/service";
import { sendOverdueReminders } from "@/lib/invoices/reminders";
import { remindersDue } from "@/lib/invoices/rules";
import { createInvoice, sendInvoice } from "@/lib/invoices/service";
import { clearBankCache } from "@/lib/paystack/banks";
import { resetSimulator } from "@/lib/paystack/simulator";
import { recordPayment } from "@/lib/payments/service";
import { payExpense } from "@/lib/payouts/service";
import { createOrder, deliverOrder } from "@/lib/sales/service";
import { updateSettings, readSettings } from "@/lib/settings/service";
import { createSupplier } from "@/lib/suppliers/service";
import { CustomerModel } from "@/models/customer";
import { BusinessModel } from "@/models/business";
import { makeFarm } from "@/test/farm";
import { InvoiceModel } from "@/models/invoice";
import { UserModel } from "@/models/user";
import { actor, seatActors } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";
import { moneyFarm, TODAY } from "@/test/money";

setupTestDb();
beforeEach(() => {
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
  clearBankCache();
  resetSimulator();
  outbox().splice(0);
});
afterEach(() => vi.unstubAllEnvs());

const ORIGIN = "https://app.fowlex.com";
const to = (address: string) => outbox().filter((m) => m.to === address);

/** A ₦500,000 invoice to The Grill (with an email), and an owner and finance person to tell. */
async function invoiced(email = "grill@x.ng") {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  await UserModel.create({ farmId: owner.farmId, email: "ada@f.com", name: "Ada Obi", role: "owner" });
  await UserModel.create({ farmId: owner.farmId, email: "fin@f.com", name: "Femi", role: "finance" });
  await UserModel.create({ farmId: owner.farmId, email: "sales@f.com", name: "Sade", role: "sales" });
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  const { batch } = await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: "2026-10-01",
      breed: "Ross 308",
      delivered: 1000,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
    },
    { confirm: true },
    TODAY,
  );
  const grill = await createCustomer(owner, { name: "The Grill", type: "lounge", email });
  const o = await createOrder(owner, {
    customerId: grill.id,
    deliveryDate: TODAY,
    lines: [{ batchId: batch.id, birds: 50, weightGrams: 0, priceKobo: 1_000_000, pricing: "perBird" }],
  });
  await deliverOrder(owner, o.id, {}, o.version, TODAY);
  const invoice = await createInvoice(owner, { orderIds: [o.id] }, TODAY);
  return { owner, grill, invoice };
}

describe("a customer's payment", () => {
  it("sends the customer a receipt; a payment recorded at the farm tells no one else", async () => {
    const { owner, invoice } = await invoiced();
    await recordPayment(owner, invoice.id, { amountKobo: 30_000_000, method: "cash", reference: "R-1" }, TODAY);
    expect(outbox()).toHaveLength(1);
    const [receipt] = to("grill@x.ng");
    expect(receipt.subject).toBe(`Payment received: ₦300,000.00 for ${invoice.number}`);
    expect(receipt.text).toContain("By: Cash\nReference: R-1\nLeft to pay: ₦200,000.00");
    // No portal login: nothing to link to.
    expect(receipt.text).not.toContain("See the invoice");
    expect(receipt.html).toContain("Thank you for your payment");
  });

  it("tells the owners and finance when it came in online, and links a portal customer to it", async () => {
    const { owner, grill, invoice } = await invoiced();
    await CustomerModel.updateOne({ _id: grill.id, businessId: owner.businessId }, { $set: { userId: oid() } });
    await recordPayment(owner, invoice.id, { amountKobo: 50_000_000, method: "paystack" }, TODAY);
    expect(to("grill@x.ng")[0].text).toContain(`Left to pay: Nothing: paid in full`);
    expect(to("grill@x.ng")[0].text).toContain(`See the invoice: ${ORIGIN}/portal/invoices/${invoice.id}`);
    for (const who of ["ada@f.com", "fin@f.com"])
      expect(to(who)[0]).toMatchObject({ subject: "The Grill paid ₦500,000.00" });
    expect(to("ada@f.com")[0].text).toContain(`${ORIGIN}/invoices?view=list&open=${invoice.id}`);
    expect(to("sales@f.com")).toEqual([]);
  });

  it("sends nothing to a customer with no email", async () => {
    const { owner, invoice } = await invoiced("");
    await recordPayment(owner, invoice.id, { amountKobo: 100, method: "bank-transfer" }, TODAY);
    expect(outbox()).toEqual([]);
  });
});

describe("overdue reminders", () => {
  it("are due the day after, a week, two weeks and a month on", () => {
    expect([0, 1, 6, 7, 13, 14, 29, 30, 90].map(remindersDue)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });

  it("remind once per step, catch up with one email, and skip farms that turned them off", async () => {
    const { owner, invoice } = await invoiced();
    await sendInvoice(owner, invoice.id, ORIGIN, TODAY);
    outbox().splice(0);
    const due = invoice.dueDate;
    const day = (n: number) => new Date(Date.parse(`${due}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    expect(await sendOverdueReminders(ORIGIN, due)).toBe(0);
    expect(await sendOverdueReminders(ORIGIN, day(1))).toBe(1);
    expect(outbox()[0]).toMatchObject({
      to: "grill@x.ng",
      subject: `Reminder: invoice ${invoice.number} is 1 day past due`,
    });
    expect(outbox()[0].text).toMatch(new RegExp(`Pay ₦500,000.00 now: ${ORIGIN}/pay/\\S+`));
    expect(await sendOverdueReminders(ORIGIN, day(2))).toBe(0);
    // Missed days: one email, not two, and the steps it passed are done.
    expect(await sendOverdueReminders(ORIGIN, day(15))).toBe(1);
    expect((await InvoiceModel.findOne({ _id: invoice.id, businessId: owner.businessId }).lean())?.remindersSent).toBe(
      3,
    );
    await updateSettings(owner, { ...(await readSettings(owner.businessId)), remindOverdue: false });
    expect(await sendOverdueReminders(ORIGIN, day(31))).toBe(0);
    expect(outbox()).toHaveLength(2);
  });

  it("leave drafts, paid invoices and customers with no email alone", async () => {
    const { owner, invoice } = await invoiced("");
    const late = new Date(Date.parse(`${invoice.dueDate}T12:00:00Z`) + 3 * 86_400_000).toISOString().slice(0, 10);
    // A draft: never sent, never chased.
    expect(await sendOverdueReminders(ORIGIN, late)).toBe(0);
    await InvoiceModel.updateOne({ _id: invoice.id, businessId: owner.businessId }, { $set: { state: "sent" } });
    expect(await sendOverdueReminders(ORIGIN, late)).toBe(0);
    // Counted as reminded, so it isn't looked at again each day.
    expect((await InvoiceModel.findOne({ _id: invoice.id, businessId: owner.businessId }).lean())?.remindersSent).toBe(
      1,
    );
    expect(outbox()).toEqual([]);
    await recordPayment(owner, invoice.id, { amountKobo: 50_000_000, method: "cash" }, TODAY);
    await InvoiceModel.updateOne({ _id: invoice.id, businessId: owner.businessId }, { $set: { remindersSent: 0 } });
    expect(await sendOverdueReminders(ORIGIN, late)).toBe(0);
  });
});

describe("payouts", () => {
  it("tell a supplier with an email they're paid", async () => {
    const { owner, feed } = await moneyFarm();
    const mill = await createSupplier(owner, {
      name: "Grain Co",
      email: "mill@x.ng",
      bank: { bankCode: "058", accountNumber: "0123456781" },
    });
    const { expense } = await createExpense(
      owner,
      {
        date: TODAY,
        supplierId: mill.id,
        lines: [{ itemId: feed.id, quantity: 2, unitCostKobo: 1_800_000 }],
        method: "paystack",
      },
      {},
      TODAY,
    );
    await payExpense(owner, expense.id);
    const [mail] = to("mill@x.ng");
    expect(mail.subject).toMatch(/ sent you ₦36,000\.00$/);
    expect(mail.text).toContain(`Our reference: ${expense.number}`);
    expect(mail.text).toMatch(/To: .*••••6781/);
  });

  it("tell the owners when a payment fails", async () => {
    const { owner, failing, purchase } = await moneyFarm();
    await UserModel.create({ farmId: owner.farmId, email: "ada@f.com", name: "Ada", role: "owner" });
    const { expense } = await createExpense(owner, purchase({ method: "paystack", supplierId: failing.id }), {}, TODAY);
    await payExpense(owner, expense.id);
    const [mail] = to("ada@f.com");
    expect(mail.subject).toMatch(/^Payment to .+ failed: ₦360,000\.00$/);
    expect(mail.text).toContain("What Paystack said\nThe bank didn't accept the transfer.");
    expect(mail.text).toContain(`${ORIGIN}/expenses?open=${expense.id}`);
  });
});

describe("expense decisions", () => {
  it("tell whoever recorded it what the owner decided", async () => {
    const { owner, manager } = await moneyFarm();
    await UserModel.create({
      _id: manager.id,
      farmId: owner.farmId,
      email: "mgr@f.com",
      name: "Bayo",
      role: "manager",
    });
    const spend = { category: "repairs", amountKobo: 25_000_000, description: "Fix the pump", method: "later" };
    const first = (await createExpense(manager, spend, {}, TODAY)).expense;
    await approveExpense(owner, first.id);
    expect(to("mgr@f.com")[0]).toMatchObject({ subject: `${first.number} was approved` });
    const second = (await createExpense(manager, spend, {}, TODAY)).expense;
    await rejectExpense(owner, second.id, "Get a second quote");
    expect(to("mgr@f.com")[1].subject).toBe(`${second.number} was rejected`);
    expect(to("mgr@f.com")[1].text).toContain("Why\nGet a second quote");
    // An owner deciding their own hears nothing.
    outbox().splice(0);
    const own = (await createExpense({ ...manager, role: "owner", id: owner.id }, spend, {}, TODAY)).expense;
    if (own.approval === "pending") await approveExpense(owner, own.id);
    expect(to("mgr@f.com")).toEqual([]);
  });
});

describe("contracts", () => {
  it("send the customer the agreed terms", async () => {
    const owner = actor({ email: "a@f.com" });
    await seatActors();
    // Mail goes out in the business's name.
    await BusinessModel.updateOne({ _id: owner.businessId }, { name: "Fowlex Farms" });
    const grill = await createCustomer(owner, { name: "The Grill", type: "lounge", email: "grill@x.ng" });
    const draft = await createContract(
      owner,
      {
        customerId: grill.id,
        pricing: "perKg",
        priceKobo: 320_000,
        minBirds: 200,
        minPer: "week",
        deliveryEvery: "weekly",
        termsDays: 14,
        startDate: "2026-11-01",
        endDate: "2027-10-31",
        notes: "",
      },
      TODAY,
    );
    await activateContract(owner, draft.id, TODAY);
    const [mail] = to("grill@x.ng");
    expect(mail.subject).toBe(`Your contract ${draft.number} with Fowlex Farms is agreed`);
    expect(mail.text).toContain(
      "Price: ₦3,200.00 a kg\nAt least: 200 birds a week\nDeliveries: Every week\nPay within: 14 days",
    );
  });
});

describe("the month's summary", () => {
  it("goes to the owners on the first, for a farm that did something last month", async () => {
    expect([previousMonth("2026-12-01"), previousMonth("2027-01-01")]).toEqual(["2026-11", "2026-12"]);
    const { owner, invoice } = await invoiced();
    await BusinessModel.updateOne({ _id: owner.businessId }, { name: "Green Acres" });
    // A farm that did nothing has no summary.
    await makeFarm({ name: "Quiet farm" });
    await sendInvoice(owner, invoice.id, ORIGIN, TODAY);
    outbox().splice(0);
    expect(await sendMonthlySummaries(ORIGIN, "2026-10-01")).toBe(0);
    expect(await sendMonthlySummaries(ORIGIN, "2026-12-01")).toBe(1);
    const [mail] = to("ada@f.com");
    expect(mail.subject).toMatch(/^November 2026: (profit|loss) of ₦/);
    expect(mail.text).toContain("Income: ₦500,000.00");
    expect(mail.text).toContain(`${ORIGIN}/finance?period=month`);
    expect(to("fin@f.com")).toEqual([]);
  });
});
