import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { afterPaid, bookSubscriptionExpense, catchUpExpenses, subscriptionCategory } from "./expense";
import { runBilling } from "./renewals";
import { listCategories } from "@/lib/expenses/categories-service";
import { deleteExpense, listExpenses, updateExpense } from "@/lib/expenses/service";
import { outbox } from "@/lib/email";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { currentPlan } from "@/lib/plans/service";
import { asPlatform } from "@/lib/tenancy/context";
import { localUploads } from "@/lib/uploads";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { DealModel } from "@/models/deal";
import { ExpenseModel } from "@/models/expense";
import { ExpenseCategoryModel } from "@/models/expense-category";
import { FarmModel } from "@/models/farm";
import { SubscriptionModel } from "@/models/subscription";
import { actor, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { mockPaystack } from "@/test/paystack";

setupTestDb();

const APP = "https://app.fowlex.com";
const NOW = new Date("2027-03-15T05:30:00Z");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  await plansMigration.up({ dryRun: false, log: () => {} });
  outbox().length = 0;
});

/** Ada's business on Starter, monthly, its period ending 15 March 2027, with a card. */
async function onStarter() {
  const ada = actor({ email: `ada+${new Types.ObjectId()}@f.com` });
  await seatMember(ada);
  const starter = (await currentPlan("starter"))!;
  const end = new Date("2027-03-15T05:00:00Z");
  await SubscriptionModel.create({
    businessId: ada.businessId,
    planId: starter.id,
    status: "active",
    currentPeriodStart: new Date("2027-02-15T05:00:00Z"),
    currentPeriodEnd: end,
    nextChargeAt: end,
    authorizationCode: "AUTH_abc123",
    card: { last4: "4081", brand: "visa", email: ada.email },
  });
  await BusinessModel.updateOne({ _id: ada.businessId }, { planId: starter.id });
  return ada;
}

describe("the subscription as the business's expense", () => {
  it("a ₦26,875 payment (₦25,000 + VAT) appears once in Expenses with its receipt; editing its category keeps the link", async () => {
    mockPaystack({ paidAt: "2027-03-15T06:00:00.000Z" });
    const ada = await onStarter();
    await runBilling(NOW, APP);
    await runBilling(NOW, APP);
    const payment = (await BillingPaymentModel.findOne({ businessId: ada.businessId, status: "success" }).lean())!;
    expect(payment.amountKobo).toBe(2_687_500);
    // Again by hand: still one.
    await bookSubscriptionExpense(payment._id);
    expect(await catchUpExpenses()).toBe(0);

    const expenses = await listExpenses(ada.businessId);
    expect(expenses).toHaveLength(1);
    const [expense] = expenses;
    expect(expense).toMatchObject({
      amountKobo: 2_687_500,
      farmId: null,
      category: "software-subscription",
      payeeName: "Fowlex",
      paymentStatus: "paid",
      method: "pos",
      date: "2027-03-15",
      paidOn: "2027-03-15",
      approval: "approved",
      fromSubscription: true,
      description: expect.stringMatching(/^Fowlex subscription, FWX-2027-\d{6}$/),
    });
    expect((await listCategories(ada.businessId)).find((c) => c.key === "software-subscription")?.name).toBe(
      "Software subscription",
    );
    // The receipt is the invoice's PDF, kept with the business's uploads.
    expect(expense.receipt!.url).toMatch(/^\/api\/uploads\//);
    expect(expense.receipt!.name).toMatch(/^Fowlex invoice FWX-2027-\d{6}\.pdf$/);
    const kept = localUploads().get(expense.receipt!.url.split("/").pop()!)!;
    expect(kept).toMatchObject({ type: "application/pdf", businessId: ada.businessId });

    // The owner files it elsewhere and charges it to their farm: still linked to the payment.
    const updated = await updateExpense(
      ada,
      expense.id,
      { category: "utilities", farmId: ada.farmId, notes: "Our farm software" },
      expense.version,
    );
    expect(updated).toMatchObject({ category: "utilities", farmId: ada.farmId, notes: "Our farm software" });
    const doc = (await ExpenseModel.findOne({ _id: expense.id, businessId: ada.businessId }).lean())!;
    expect(doc.source).toMatchObject({ kind: "subscription", id: payment._id });
    // Shared again; a farm that isn't theirs is refused.
    expect(await updateExpense(ada, expense.id, { farmId: null }, updated.version)).toMatchObject({ farmId: null });
    await expect(
      updateExpense(ada, expense.id, { farmId: String(new Types.ObjectId()) }, updated.version + 1),
    ).rejects.toMatchObject({ code: "invalid_expense" });
    // And it can't be deleted: it's what they paid.
    await expect(deleteExpense(ada, expense.id)).rejects.toMatchObject({ code: "from_subscription" });
    expect(outbox().find((m) => m.subject.startsWith("Your Fowlex receipt"))!.text).toContain(
      "It's in your expenses too",
    );
  });

  it("a period a deal made free books nothing", async () => {
    mockPaystack();
    const ada = await onStarter();
    await DealModel.create({
      businessId: ada.businessId,
      kind: "percent",
      value: 100,
      startsAt: new Date("2027-01-01T00:00:00Z"),
      reason: "On Fowlex before billing started",
    });
    await runBilling(NOW, APP);
    expect(await BillingPaymentModel.countDocuments({ businessId: ada.businessId, status: "success" })).toBe(1);
    expect(await listExpenses(ada.businessId)).toHaveLength(0);
    expect(await bookSubscriptionExpense(new Types.ObjectId())).toBeNull();
  });

  it("uses a category they already named so, and keeps the download link when uploads are off", async () => {
    mockPaystack();
    const ada = await onStarter();
    await ExpenseCategoryModel.create({
      businessId: ada.businessId,
      key: "c-abc12345",
      name: "Software Subscription",
      nameKey: "software subscription",
    });
    expect(await subscriptionCategory(ada.businessId)).toBe("c-abc12345");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("UPLOADS_LOCAL", "");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await runBilling(NOW, APP);
    const [expense] = await listExpenses(ada.businessId);
    expect(expense.category).toBe("c-abc12345");
    expect(expense.receipt!.url).toMatch(/^\/api\/billing\/invoices\/[0-9a-f]{24}\/pdf$/);
    expect(log).toHaveBeenCalledWith("[billing] keeping the receipt", expect.any(String), expect.anything());
  });

  it("the daily job books one left behind; trouble booking is logged and never stops the invoice", async () => {
    mockPaystack();
    const ada = await onStarter();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const spy = vi.spyOn(ExpenseModel, "create").mockRejectedValueOnce(new Error("Database down"));
    await runBilling(NOW, APP);
    expect(log).toHaveBeenCalledWith("[billing] booking the expense", expect.any(String), expect.anything());
    expect(outbox().filter((m) => m.subject.startsWith("Your Fowlex receipt"))).toHaveLength(1);
    spy.mockRestore();
    // The same run's catch-up booked it.
    expect(await listExpenses(ada.businessId)).toHaveLength(1);
    expect(await catchUpExpenses()).toBe(0);
    // Another category already holding the key: the one made a moment ago is used.
    await ExpenseCategoryModel.deleteMany({ businessId: ada.businessId });
    await ExpenseCategoryModel.create({
      businessId: ada.businessId,
      key: "software-subscription",
      name: "Apps",
      nameKey: "apps",
    });
    expect(await subscriptionCategory(ada.businessId)).toBe("software-subscription");
    // A failing one in the daily job is logged and skipped.
    const paid = (await BillingPaymentModel.findOne({ businessId: ada.businessId, status: "success" }).lean())!;
    await asPlatform(() => ExpenseModel.deleteMany({ "source.id": paid._id }));
    vi.spyOn(ExpenseModel, "create").mockRejectedValueOnce(new Error("Database down"));
    expect(await catchUpExpenses()).toBe(0);
    expect(log).toHaveBeenCalledWith("[billing] booking", String(paid._id), expect.anything());
    // Two runs at once: the second finds it booked.
    vi.spyOn(ExpenseModel, "create").mockRejectedValueOnce(Object.assign(new Error("dup"), { code: 11000 }));
    expect(await bookSubscriptionExpense(paid._id)).toBeNull();
    await afterPaid(paid._id, APP);
    expect(await FarmModel.countDocuments({ businessId: ada.businessId })).toBe(1);
    expect(await listExpenses(ada.businessId)).toHaveLength(1);
  });
});
