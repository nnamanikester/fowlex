import { Types } from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";

import { bookByMonth, cashByMonth, financeAnalytics, payables } from "./analytics";
import { monthPnl } from "./pnl";
import { wholeBusiness } from "./scope";
import { periodRange } from "@/lib/analytics/period";
import { buildReport } from "@/lib/reports/build";
import { ExpenseModel } from "@/models/expense";
import { InvoiceModel } from "@/models/invoice";
import { PaymentModel } from "@/models/payment";
import { WalletTransactionModel } from "@/models/wallet-transaction";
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
  const entry = (
    createdAt: string,
    direction: "credit" | "debit",
    amount: number,
    { mode = "test", status = "success", charge = 0 } = {},
  ) =>
    WalletTransactionModel.collection.insertOne({
      walletId: new Types.ObjectId(),
      ownerType: "business",
      businessId,
      countryCode: "NG",
      currency: "NGN",
      mode,
      direction,
      amount,
      charge,
      category: direction === "credit" ? "payment" : "payout",
      status,
      reference: `r-${Math.random()}`,
      createdAt: new Date(createdAt),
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
  // The wallet: ₦1,000,000 in September; October +₦300,000 (₦300,850 less ₦850 of fees) −₦100,000;
  // November +₦600,000 −₦150,000 (the last at 11pm on the 27th, Lagos time).
  await entry("2026-09-15T10:00:00Z", "credit", 100_000_000);
  await entry("2026-10-12T10:00:00Z", "credit", 30_085_000, { charge: 85_000 });
  await entry("2026-10-20T10:00:00Z", "debit", 9_997_500, { charge: 2_500 });
  await entry("2026-11-12T10:00:00Z", "credit", 60_000_000);
  await entry("2026-11-27T22:00:00Z", "debit", 15_000_000);
  // Another mode's wallet is its own; history from before wallets and money still held don't move it.
  await entry("2026-11-12T10:00:00Z", "credit", 99_000_000, { mode: "live" });
  await entry("2026-11-13T10:00:00Z", "credit", 99_000_000, { status: "imported" });
  await entry("2026-11-14T10:00:00Z", "debit", 99_000, { status: "processing" });
  return String(businessId);
}

describe("the wallet by month", () => {
  it("is in less out each month: the change in the balance (the plan's check)", async () => {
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
    // No months, nothing to show.
    expect(await bookByMonth(businessId, [])).toBeNull();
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
    // The wallet in the month: November's in and out, and what it held at its end.
    expect(a.book).toEqual([{ month: "2026-11", inKobo: 60_000_000, outKobo: 15_000_000, balanceKobo: 165_000_000 }]);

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
