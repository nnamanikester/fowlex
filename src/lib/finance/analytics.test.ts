import { Types } from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";

import { bookByMonth, cashByMonth, financeAnalytics, payables } from "./analytics";
import { monthPnl } from "./pnl";
import { wholeBusiness } from "./scope";
import { periodRange } from "@/lib/analytics/period";
import { buildReport } from "@/lib/reports/build";
import { BalanceEntryModel } from "@/models/balance-entry";
import { ExpenseModel } from "@/models/expense";
import { InvoiceModel } from "@/models/invoice";
import { PaymentModel } from "@/models/payment";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();
afterEach(() => vi.unstubAllEnvs());

const TODAY = "2026-11-28";

async function farm() {
  const businessId = new Types.ObjectId();
  const customerId = new Types.ObjectId();
  const invoice = (issueDate: string, totalKobo: number) =>
    InvoiceModel.collection.insertOne({
      businessId,
      customerId,
      number: `INV-${Math.random()}`,
      state: "sent",
      issueDate,
      dueDate: issueDate,
      orderIds: [],
      subtotalKobo: totalKobo,
      discountKobo: 0,
      vatKobo: 0,
      totalKobo,
      paidKobo: 0,
      deletedAt: null,
    });
  const expense = (date: string, amountKobo: number, paymentStatus = "paid", paidOn: string | null = date) =>
    ExpenseModel.collection.insertOne({
      businessId,
      number: `EXP-${Math.random()}`,
      category: "rent",
      date,
      amountKobo,
      approval: "approved",
      capital: false,
      batchId: null,
      paymentStatus,
      paidOn,
      deletedAt: null,
    });
  const payment = (date: string, amountKobo: number) =>
    PaymentModel.collection.insertOne({
      businessId,
      invoiceId: new Types.ObjectId(),
      amountKobo,
      method: "cash",
      date,
      deletedAt: null,
    });
  const entry = (occurredAt: string, direction: "credit" | "debit", amountKobo: number, mode = "simulated") =>
    BalanceEntryModel.collection.insertOne({
      businessId,
      mode,
      key: `k-${Math.random()}`,
      direction,
      category: direction === "credit" ? "collection" : "transfer",
      amountKobo,
      occurredAt: new Date(occurredAt),
      channel: "simulator",
      status: "confirmed",
      deletedAt: null,
    });
  // October: ₦500,000 invoiced, ₦300,000 paid in, ₦100,000 of rent paid. November: ₦800,000
  // invoiced (₦200,000 long overdue), ₦600,000 in, ₦150,000 out, ₦50,000 still owed.
  await invoice("2026-10-10", 50_000_000);
  await invoice("2026-11-10", 60_000_000);
  await invoice("2026-07-01", 20_000_000);
  await payment("2026-10-12", 30_000_000);
  await payment("2026-11-12", 60_000_000);
  await expense("2026-10-05", 10_000_000);
  await expense("2026-11-05", 15_000_000);
  await expense("2026-09-01", 5_000_000, "unpaid", null);
  // The Paystack book: ₦1,000,000 in September; October +₦300,000 −₦100,000; November +₦600,000
  // −₦150,000 (the last at 11pm on the 27th, Lagos time).
  await entry("2026-09-15T10:00:00Z", "credit", 100_000_000);
  await entry("2026-10-12T10:00:00Z", "credit", 30_000_000);
  await entry("2026-10-20T10:00:00Z", "debit", 10_000_000);
  await entry("2026-11-12T10:00:00Z", "credit", 60_000_000);
  await entry("2026-11-27T22:00:00Z", "debit", 15_000_000);
  // Another mode's book is its own.
  await entry("2026-11-12T10:00:00Z", "credit", 99_000_000, "test");
  return String(businessId);
}

describe("the Paystack book by month", () => {
  it("is in less out each month: the change in the balance (the plan's check)", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "");
    vi.stubEnv("PAYSTACK_SIMULATE", "1");
    const businessId = await farm();
    const book = (await bookByMonth(businessId, ["2026-10", "2026-11"]))!;
    expect(book).toEqual([
      { month: "2026-10", inKobo: 30_000_000, outKobo: 10_000_000, balanceKobo: 120_000_000 },
      { month: "2026-11", inKobo: 60_000_000, outKobo: 15_000_000, balanceKobo: 165_000_000 },
    ]);
    let before = 100_000_000; // September's closing balance.
    for (const m of book) {
      expect(m.inKobo - m.outKobo).toBe(m.balanceKobo - before);
      before = m.balanceKobo;
    }
    // Without Paystack, there's no book.
    vi.stubEnv("PAYSTACK_SIMULATE", "");
    expect(await bookByMonth(businessId, ["2026-11"])).toBeNull();
  });
});

describe("financeAnalytics", () => {
  it("takes the reports' own sums: profit and loss, cash in and out, who owes whom", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "");
    const businessId = await farm();
    const period = periodRange("month", TODAY);
    const a = await financeAnalytics(wholeBusiness(businessId), period, TODAY);

    const november = await monthPnl(wholeBusiness(businessId), "2026-11", "accrual", TODAY);
    expect(a.pnl).toMatchObject({ incomeKobo: november.incomeKobo, costKobo: november.costKobo });
    // October to the 28th: the month before, to compare with.
    const october = await monthPnl(wholeBusiness(businessId), "2026-10", "accrual", "2026-10-28");
    expect(a.previousPnl).toMatchObject({ incomeKobo: october.incomeKobo, costKobo: october.costKobo });

    // Cash is the cash flow report's.
    expect(a.cash).toEqual([{ month: "2026-11", inKobo: 60_000_000, outKobo: 15_000_000, netKobo: 45_000_000 }]);
    const report = await buildReport(wholeBusiness(businessId), "cashflow", {
      period: periodRange("year", TODAY),
      by: "month",
      basis: "accrual",
      today: TODAY,
    });
    expect(report.rows.find((r) => r[0] === "2026-11")!.slice(1, 3)).toEqual([60_000_000, 15_000_000]);
    expect(a.cashTotals).toEqual({ inKobo: 60_000_000, outKobo: 15_000_000 });
    expect(a.previousCash).toEqual({ inKobo: 30_000_000, outKobo: 10_000_000 });

    // Costs by kind add up to the month's costs.
    const [c] = a.costs;
    expect(c.chicks + c.feed + c.medication + c.labour + c.other + c.sharedKobo).toBe(november.costKobo);
    // Customers owe all three invoices (July's 90+ days late); the farm owes September's rent.
    expect(a.receivables.totalKobo).toBe(130_000_000);
    expect(a.receivables.bands["90+"]).toBe(20_000_000);
    expect(a.payables).toEqual({
      bands: { "0-30": 0, "31-60": 0, "61-90": 5_000_000, "90+": 0 },
      totalKobo: 5_000_000,
    });
    expect(a.book).toBeNull();

    // Net cash carried on from October, the first month money moved.
    expect(a.cashAhead.method).toBe("line");
    expect(a.cashAhead.points[0]).toMatchObject({ month: "2026-10", actualKobo: 20_000_000 });
  });

  it("is empty for a new business", async () => {
    vi.stubEnv("PAYSTACK_SECRET_KEY", "");
    const a = await financeAnalytics(wholeBusiness(String(oid())), periodRange("6m", TODAY), TODAY);
    expect(a.cash).toHaveLength(6);
    expect(a.cashTotals).toEqual({ inKobo: 0, outKobo: 0 });
    expect(a.cashAhead).toEqual({ points: [], method: null, lowConfidence: false });
    expect(a.payables.totalKobo).toBe(0);
    expect(await cashByMonth(String(oid()), "2026-11-01", "2026-11-28", [])).toEqual([]);
    expect(await payables(String(oid()), TODAY)).toMatchObject({ totalKobo: 0 });
  });
});
