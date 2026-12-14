import { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";

import { overview } from "./overview";
import { monthPnl, yearPnl } from "./pnl";
import { wholeBusiness } from "./scope";
import { moneyScopeOf } from "@/lib/farms/service";
import { createBatch } from "@/lib/batches/service";
import { createExpense } from "@/lib/expenses/service";
import { createHouse } from "@/lib/houses/service";
import { aging } from "@/lib/statements/service";
import { ContractModel } from "@/models/contract";
import { CustomerModel } from "@/models/customer";
import { ExpenseModel } from "@/models/expense";
import { InvoiceModel } from "@/models/invoice";
import { actor, seatActors } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-28";

async function farm() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  const businessId = new Types.ObjectId(owner.businessId);
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: "2026-10-01",
      breed: "Ross 308",
      delivered: 1000,
      pricePerChickKobo: 0,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
    },
    { confirm: true },
    TODAY,
  );
  const spend = (date: string, amountKobo: number) =>
    createExpense(
      owner,
      { date, category: "rent", description: "Rent", amountKobo, payeeName: "", method: "cash" },
      {},
      TODAY,
    );
  await spend("2026-10-05", 3_000_000);
  await spend("2026-11-05", 5_000_000);
  // One waiting for an owner.
  const waiting = await spend("2026-11-06", 100);
  await ExpenseModel.updateOne(
    { _id: waiting.expense?.id ?? (waiting as { id?: string }).id },
    { $set: { approval: "pending" } },
  );

  const customerId = (await CustomerModel.collection.insertOne({ businessId, name: "Suya Spot", deletedAt: null }))
    .insertedId;
  const invoice = (fields: Record<string, unknown>) =>
    InvoiceModel.collection.insertOne({
      businessId,
      customerId,
      orderIds: [],
      discountKobo: 0,
      vatKobo: 0,
      paidKobo: 0,
      state: "sent",
      deletedAt: null,
      ...fields,
    });
  // October's ₦600,000 is overdue with ₦100,000 paid; November's ₦250,000 isn't due yet.
  await invoice({
    number: "INV-1",
    issueDate: "2026-10-10",
    dueDate: "2026-10-24",
    subtotalKobo: 60_000_000,
    totalKobo: 60_000_000,
    paidKobo: 10_000_000,
  });
  await invoice({
    number: "INV-2",
    issueDate: "2026-11-20",
    dueDate: "2026-12-04",
    subtotalKobo: 25_000_000,
    totalKobo: 25_000_000,
  });
  // A contract ending within the month, and one ending later.
  const contract = (number: string, endDate: string) =>
    ContractModel.collection.insertOne({
      businessId,
      customerId,
      number,
      pricing: "perKg",
      priceKobo: 300_000,
      status: "active",
      startDate: "2026-06-01",
      endDate,
      deletedAt: null,
    });
  const ending = (await contract("CON-1", "2026-12-15")).insertedId;
  await contract("CON-2", "2027-03-01");
  return { owner, ending };
}

describe("the Overview", () => {
  it("shows the reports' own numbers, and what needs attention", async () => {
    const { owner, ending } = await farm();
    // A lone farm's money is its business's (the Overview page asks moneyScopeOf).
    const data = await overview(await moneyScopeOf(owner), TODAY);

    // The plan's check: every number matches the report it comes from.
    const month = await monthPnl(wholeBusiness(owner.businessId), "2026-11", "accrual", TODAY);
    const year = await yearPnl(wholeBusiness(owner.businessId), 2026, "accrual", TODAY);
    expect(data.current).toMatchObject({
      period: "month",
      from: "2026-11-01",
      to: TODAY,
      incomeKobo: month.incomeKobo,
      costKobo: month.costKobo,
      profitKobo: month.profitKobo,
      marginPct: month.marginPct,
    });
    expect(data.year).toMatchObject({
      year: 2026,
      incomeKobo: year.incomeKobo,
      costKobo: year.costKobo,
      profitKobo: year.profitKobo,
    });
    expect(data.owedKobo).toBe((await aging(owner.businessId, TODAY)).totalKobo);
    expect(data.current).toMatchObject({ incomeKobo: 25_000_000, costKobo: 5_000_000 });
    expect(data.year).toMatchObject({ incomeKobo: 85_000_000, costKobo: 8_000_000 });
    expect(data.owedKobo).toBe(75_000_000);
    expect(data.overdue).toEqual({ count: 1, kobo: 50_000_000 });

    // Twelve months of trend, the last two with income.
    expect(data.trend).toHaveLength(12);
    expect(data.trend[0].month).toBe("2025-12");
    expect(data.trend.slice(-2)).toEqual([
      { month: "2026-10", incomeKobo: 60_000_000, costKobo: 3_000_000, profitKobo: 57_000_000 },
      { month: "2026-11", incomeKobo: 25_000_000, costKobo: 5_000_000, profitKobo: 20_000_000 },
    ]);
    // Last month to the same day, to compare this month so far with.
    const october = await monthPnl(wholeBusiness(owner.businessId), "2026-10", "accrual", "2026-10-28");
    expect(data.previous).toMatchObject({
      incomeKobo: october.incomeKobo,
      costKobo: october.costKobo,
    });
    // The batch on the farm: its birds at today's weight, at the contracts' ₦3,000 a kg.
    expect(data.headingToSale.map((b) => b.liveBirds)).toEqual([1000]);
    const [b] = data.headingToSale;
    expect(data.live).toEqual({ birds: 1000, valueKobo: Math.round((1000 * b.weightNowGrams * 300_000) / 1000) });
    expect(data.owingKobo).toBe(0);
    expect(data.paystackKobo).toBeNull();
    expect(data.alerts).toEqual([
      { kind: "overdue", title: "1 invoice overdue", detail: expect.any(String), href: "/invoices" },
      {
        kind: "contract",
        title: "Suya Spot's contract ends on 2026-12-15",
        detail: expect.any(String),
        href: `/contracts/${String(ending)}`,
      },
      { kind: "approval", title: "1 expense waiting for approval", detail: expect.any(String), href: "/expenses" },
    ]);
  });

  it("adds up what's owed to suppliers: unpaid and on its way, not paid", async () => {
    const { owner } = await farm();
    const farmId = new Types.ObjectId(owner.farmId);
    const expense = (paymentStatus: string, amountKobo: number) =>
      ExpenseModel.collection.insertOne({
        farmId,
        businessId: new Types.ObjectId(owner.businessId),
        number: `EXP-${Math.random()}`,
        supplierId: new Types.ObjectId(),
        category: "feed",
        date: "2026-11-02",
        amountKobo,
        approval: "approved",
        paymentStatus,
        deletedAt: null,
      });
    await expense("unpaid", 4_000_000);
    await expense("paying", 1_000_000);
    await expense("paid", 9_000_000);
    expect((await overview(owner, TODAY)).owingKobo).toBe(5_000_000);
  });

  it("counts in plurals, names a contract's removed customer, values birds a bird, and reads Paystack", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "");
    vi.stubEnv("PAYSTACK_SIMULATE", "1");
    const { owner } = await farm();
    const farmId = new Types.ObjectId(owner.farmId);
    const businessId = new Types.ObjectId(owner.businessId);
    // A second overdue invoice and a second approval waiting.
    await InvoiceModel.collection.insertOne({
      businessId,
      customerId: new Types.ObjectId(),
      number: "INV-3",
      orderIds: [],
      issueDate: "2026-10-01",
      dueDate: "2026-10-15",
      subtotalKobo: 1_000_000,
      discountKobo: 0,
      vatKobo: 0,
      totalKobo: 1_000_000,
      paidKobo: 0,
      state: "sent",
      deletedAt: null,
    });
    await ExpenseModel.updateMany({ farmId }, { $set: { approval: "pending" } });
    // Every contract per bird now; one more, ending today, for a customer since removed.
    await ContractModel.collection.updateMany({ businessId }, { $set: { pricing: "perBird", priceKobo: 700_000 } });
    await ContractModel.collection.insertOne({
      businessId,
      customerId: new Types.ObjectId(),
      number: "CON-3",
      pricing: "perBird",
      priceKobo: 700_000,
      status: "active",
      startDate: "2026-06-01",
      endDate: TODAY,
      deletedAt: null,
    });
    const data = await overview(owner, TODAY);
    expect(data.alerts.map((a) => a.title)).toEqual(
      expect.arrayContaining([
        "2 invoices overdue",
        "A customer's contract ends today",
        expect.stringMatching(/^\d+ expenses waiting for approval$/),
      ]),
    );
    expect(data.live).toEqual({ birds: 1000, valueKobo: 1000 * 700_000 });
    expect(data.paystackKobo).toBe(0);
    vi.unstubAllEnvs();
  });

  it("is calm for a new business", async () => {
    const data = await overview(wholeBusiness(String(oid())), TODAY);
    expect(data.live).toEqual({ birds: 0, valueKobo: null });
    expect(data).toMatchObject({ owedKobo: 0, overdue: { count: 0, kobo: 0 }, alerts: [] });
    expect(data.current).toMatchObject({ incomeKobo: 0, profitKobo: 0, marginPct: null });
  });
});
