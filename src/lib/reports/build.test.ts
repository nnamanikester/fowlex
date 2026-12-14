import { Types } from "mongoose";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";

import { buildReport, readOptions, reportFarm } from "./build";
import { reportCsv, reportPdf } from "./export";
import { csvCell, csvHeader, monthLabel, showCell } from "./table";
import { customRange, periodRange } from "@/lib/analytics/period";
import { createBatch } from "@/lib/batches/service";
import { createFarm } from "@/lib/businesses/service";
import { wholeBusiness } from "@/lib/finance/scope";
import { createExpense } from "@/lib/expenses/service";
import { createHouse } from "@/lib/houses/service";
import { CustomerModel } from "@/models/customer";
import { ExpenseModel } from "@/models/expense";
import { InvoiceModel } from "@/models/invoice";
import { PaymentModel } from "@/models/payment";
import { PayrollRunModel } from "@/models/payroll-run";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-28";
const options = (over: Partial<Parameters<typeof buildReport>[2]> = {}) => ({
  period: periodRange("year", TODAY),
  basis: "accrual" as const,
  by: "month" as const,
  today: TODAY,
  ...over,
});

/**
 * A small farm's year. One batch from 1 October. Spending: October rent ₦30,000 (paid 5 Oct),
 * November feed ₦200,000 (paid 10 Nov) and transport ₦15,000 (unpaid), and a rejected ₦99.
 * Sales: Suya Spot ₦300,000 invoiced 20 Oct and paid ₦100,000 on 2 Nov; Grill House ₦120,000
 * invoiced 15 Nov, due 22 Nov, unpaid. Payroll: October's run, two people.
 */
async function farm() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  const farmId = new Types.ObjectId(owner.farmId);
  const businessId = new Types.ObjectId(owner.businessId);
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  const { batch } = await createBatch(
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
  const spend = async (date: string, category: string, amountKobo: number, paidOn: string | null) => {
    const made = await createExpense(
      owner,
      { date, category, description: category, amountKobo, payeeName: "", method: "cash" },
      {},
      TODAY,
    );
    const id = made.expense?.id ?? (made as { id?: string }).id;
    await ExpenseModel.updateOne({ _id: id, farmId }, { $set: { paymentStatus: paidOn ? "paid" : "unpaid", paidOn } });
    return id;
  };
  await spend("2026-10-05", "rent", 3_000_000, "2026-10-05");
  await spend("2026-11-10", "feed", 20_000_000, "2026-11-10");
  await spend("2026-11-12", "transport", 1_500_000, null);
  const rejected = await spend("2026-11-13", "other", 99, null);
  await ExpenseModel.updateOne({ _id: rejected, farmId }, { $set: { approval: "rejected" } });

  const customer = async (name: string) =>
    (await CustomerModel.collection.insertOne({ businessId, name, deletedAt: null })).insertedId;
  const suya = await customer("Suya Spot");
  const grill = await customer("Grill House");
  const invoice = async (customerId: Types.ObjectId, issueDate: string, dueDate: string, totalKobo: number) =>
    (
      await InvoiceModel.collection.insertOne({
        businessId,
        customerId,
        number: `INV-${issueDate}`,
        orderIds: [],
        issueDate,
        dueDate,
        subtotalKobo: totalKobo,
        discountKobo: 0,
        vatKobo: 0,
        totalKobo,
        paidKobo: 0,
        state: "sent",
        deletedAt: null,
      })
    ).insertedId;
  const first = await invoice(suya, "2026-10-20", "2026-11-03", 30_000_000);
  await invoice(grill, "2026-11-15", "2026-11-22", 12_000_000);
  await InvoiceModel.updateOne({ _id: first, businessId }, { $set: { paidKobo: 10_000_000 } });
  await PaymentModel.collection.insertOne({
    businessId,
    customerId: suya,
    invoiceId: first,
    date: "2026-11-02",
    amountKobo: 10_000_000,
    method: "transfer",
    deletedAt: null,
  });
  const line = (name: string, grossKobo: number, bonusKobo: number, deductionKobo: number, advanceKobo: number) => ({
    employeeId: new Types.ObjectId(),
    name,
    payType: "monthly",
    rateKobo: grossKobo,
    units: 1,
    grossKobo,
    bonusKobo,
    deductionKobo,
    advanceKobo,
    netKobo: grossKobo + bonusKobo - deductionKobo - advanceKobo,
    excluded: false,
  });
  await PayrollRunModel.collection.insertOne({
    businessId,
    number: "PAY-1",
    period: "2026-10",
    status: "approved",
    lines: [
      line("Musa", 8_000_000, 500_000, 0, 1_000_000),
      line("Ngozi", 6_000_000, 0, 200_000, 0),
      { ...line("Left", 1, 0, 0, 0), excluded: true },
    ],
    deletedAt: null,
  });
  // A draft run doesn't count.
  await PayrollRunModel.collection.insertOne({
    businessId,
    number: "PAY-2",
    period: "2026-11",
    status: "draft",
    lines: [line("Musa", 8_000_000, 0, 0, 0)],
    deletedAt: null,
  });
  return { owner, batch };
}

describe("the reports", () => {
  it("cash flow: money in by payment day, money out by the day it was paid", async () => {
    const { owner } = await farm();
    const r = await buildReport(wholeBusiness(owner.businessId), "cashflow", options());
    expect(r.rows.slice(-2)).toEqual([
      ["2026-10", 0, 3_000_000, -3_000_000, -3_000_000],
      ["2026-11", 10_000_000, 20_000_000, -10_000_000, -13_000_000],
    ]);
    expect(r.rows).toHaveLength(11);
    expect(r.total).toEqual(["Total", 10_000_000, 23_000_000, -13_000_000, null]);
  });

  it("expenses by category: approved spending, biggest first, with its share", async () => {
    const { owner } = await farm();
    const r = await buildReport(wholeBusiness(owner.businessId), "expenses", options());
    expect(r.rows).toEqual([
      ["Feed", 1, 20_000_000, 81.6],
      ["Rent", 1, 3_000_000, 12.2],
      ["Transport", 1, 1_500_000, 6.1],
    ]);
    expect(r.total).toEqual(["Total", 3, 24_500_000, 100]);
  });

  it("sales by customer: invoiced, paid in the year, and owed now", async () => {
    const { owner } = await farm();
    const r = await buildReport(wholeBusiness(owner.businessId), "sales", options());
    expect(r.rows).toEqual([
      ["Suya Spot", 1, 30_000_000, 10_000_000, 20_000_000],
      ["Grill House", 1, 12_000_000, 0, 12_000_000],
    ]);
    expect(r.total).toEqual(["Total", 2, 42_000_000, 10_000_000, 32_000_000]);
  });

  it("covers any days chosen: exact for cash, spending and pay; profit in whole months", async () => {
    const { owner } = await farm();
    // 1 to 11 November: the ₦100,000 payment of the 2nd and the ₦200,000 feed paid on the 10th.
    const days = options({ period: customRange("2026-11-01", "2026-11-11", TODAY) });
    const cash = await buildReport(wholeBusiness(owner.businessId), "cashflow", days);
    expect(cash.period).toBe("1–11 Nov 2026");
    expect(cash.rows).toEqual([["2026-11", 10_000_000, 20_000_000, -10_000_000, -10_000_000]]);
    expect(cash.filename).toBe("fowlex-fowlex-farms-cash-flow-2026-11-01-to-2026-11-11");
    // The transport on the 12th is after these days.
    expect((await buildReport(wholeBusiness(owner.businessId), "expenses", days)).rows).toEqual([
      ["Feed", 1, 20_000_000, 100],
    ]);
    expect((await buildReport(wholeBusiness(owner.businessId), "sales", days)).rows).toEqual([
      ["Suya Spot", 0, 0, 10_000_000, 20_000_000],
    ]);
    // October's pay run is before these days.
    expect((await buildReport(wholeBusiness(owner.businessId), "payroll", days)).rows).toEqual([]);
    // Profit is shared out month by month: November, to today.
    const profit = await buildReport(wholeBusiness(owner.businessId), "profit", days);
    expect(profit.period).toBe("1–28 Nov 2026, invoiced");
    expect(profit.rows.map((r) => r[0])).toEqual(["2026-11"]);
    expect(profit.note).toContain("Profit is worked out in whole months.");
    // Quarters across a new year, in order.
    const quarters = await buildReport(
      wholeBusiness(owner.businessId),
      "profit",
      options({ by: "quarter", period: customRange("2025-12-01", "2026-01-31", TODAY) }),
    );
    expect(quarters.rows.map((r) => r[0])).toEqual(["Q4 2025", "Q1 2026"]);
  });

  it("who owes what: by how late, as of today", async () => {
    const { owner } = await farm();
    const r = await buildReport(wholeBusiness(owner.businessId), "aging", options());
    expect(r.period).toBe("As of 28 Nov 2026");
    expect(r.columns.map((c) => c.header)).toEqual([
      "Customer",
      "Up to 30 days",
      "31 to 60 days",
      "61 to 90 days",
      "Over 90 days",
      "Total",
    ]);
    expect(r.total).toEqual(["Total", 32_000_000, 0, 0, 0, 32_000_000]);
  });

  it("payroll: approved runs only, without anyone left out", async () => {
    const { owner } = await farm();
    const r = await buildReport(wholeBusiness(owner.businessId), "payroll", options());
    expect(r.rows).toEqual([["2026-10", 2, 14_000_000, 500_000, 200_000, 1_000_000, 13_300_000]]);
    expect(r.total).toEqual(["Total", null, 14_000_000, 500_000, 200_000, 1_000_000, 13_300_000]);
  });

  it("profit and loss: by month, by quarter (the sum of its months) and by batch", async () => {
    const { owner, batch } = await farm();
    const months = await buildReport(wholeBusiness(owner.businessId), "profit", options());
    const quarters = await buildReport(wholeBusiness(owner.businessId), "profit", options({ by: "quarter" }));
    expect(months.rows).toHaveLength(11);
    expect(quarters.rows.map((r) => r[0])).toEqual(["Q1 2026", "Q2 2026", "Q3 2026", "Q4 2026"]);
    // Q4 is October and November.
    const q4 = quarters.rows[3];
    expect(q4[1]).toBe((months.rows[9][1] as number) + (months.rows[10][1] as number));
    expect(quarters.total).toEqual(months.total);
    expect(months.total).toEqual(["Total", 42_000_000, 0, 24_500_000, 17_500_000, 41.7]);
    const batches = await buildReport(
      wholeBusiness(owner.businessId),
      "profit",
      options({ by: "batch", basis: "cash" }),
    );
    expect(batches).toMatchObject({
      period: "All batches, cash received",
      filename: "fowlex-fowlex-farms-profit-by-batch-cash",
    });
    expect(batches.rows).toEqual([[batch.code, "2026-10-01", 0, 0, 24_500_000, -24_500_000, null, 24_500, null]]);
  });
});

describe("exports", () => {
  it("a CSV opens in Excel with naira amounts as numbers and ISO dates", async () => {
    const { owner } = await farm();
    const csv = reportCsv(await buildReport(wholeBusiness(owner.businessId), "cashflow", options()));
    expect(csv.startsWith("﻿")).toBe(true);
    const lines = csv.slice(1).trimEnd().split("\r\n");
    // Whose it is and what it covers, then the table: a business with one farm goes by its name.
    expect(lines[0]).toMatch(/^"Cash flow · Fowlex Farms","/);
    expect(lines[1]).toBe("");
    expect(lines[2]).toBe('"Month","Money in (NGN)","Money out (NGN)","Net (NGN)","Net so far (NGN)"');
    expect(lines).toContain('"2026-11",100000,200000,-100000,-130000');
    expect(lines.at(-1)).toBe('"Total",100000,230000,-130000,');
    const batches = reportCsv(await buildReport(wholeBusiness(owner.businessId), "profit", options({ by: "batch" })));
    expect(batches).toContain(',"2026-10-01",0,0,245000,-245000,,245,');
  });

  it("a PDF has every row, a header on every page, and the totals", async () => {
    const r = {
      kind: "sales",
      title: "Sales by customer",
      period: "2026",
      columns: [
        { header: "Customer", kind: "text" as const },
        { header: "Invoiced", kind: "money" as const },
      ],
      rows: Array.from({ length: 70 }, (_, i) => [`Customer ${i}`, i * 100_000]),
      total: ["Total", 241_500_000],
      filename: "x",
      note: "A note.",
      farm: "All farms",
    };
    const doc = await PDFDocument.load(await reportPdf(r, "Fowlex Farms"));
    // 70 rows: three pages, the header on each.
    expect(doc.getPageCount()).toBe(3);
    expect(doc.getTitle()).toBe("Sales by customer · All farms 2026");
    // Wide reports go landscape; an empty one says so.
    const wide = await PDFDocument.load(
      await reportPdf(
        {
          ...r,
          columns: Array.from({ length: 7 }, (_, i) => ({ header: `C${i}`, kind: "money" as const })),
          rows: [],
          total: null,
        },
        "",
      ),
    );
    const [w, h] = [wide.getPage(0).getWidth(), wide.getPage(0).getHeight()];
    expect(w).toBeGreaterThan(h);
  });

  it("shows cells for people and spreadsheets", () => {
    expect(monthLabel("2026-11")).toBe("Nov 2026");
    const naira = (k: number) => `N${k / 100}`;
    expect(showCell("2026-11-05", "date", naira)).toBe("5 Nov 2026");
    expect(showCell("2026-11", "month", naira)).toBe("Nov 2026");
    expect(showCell(150_000, "money", naira)).toBe("N1500");
    expect(showCell(12.5, "percent", naira)).toBe("12.5%");
    expect(showCell(1234, "number", naira)).toBe("1,234");
    expect(showCell(null, "money", naira)).toBe("–");
    expect(showCell("Q1", "text", naira)).toBe("Q1");
    expect(showCell("Total", "month", naira)).toBe("Total");
    expect(showCell("Total", "date", naira)).toBe("Total");
    expect(csvCell(150_050, "money")).toBe(1500.5);
    expect(csvCell(12.5, "percent")).toBe(12.5);
    expect(csvCell(null, "money")).toBeNull();
    expect(csvCell("2026-11-05", "date")).toBe("2026-11-05");
    expect(csvHeader({ header: "Spent", kind: "money" })).toBe("Spent (NGN)");
    expect(csvHeader({ header: "Share", kind: "percent" })).toBe("Share (%)");
    expect(csvHeader({ header: "Month", kind: "month" })).toBe("Month");
  });

  it("reads its options from the address, with defaults", () => {
    const read = (q: string) => readOptions(new URLSearchParams(q), TODAY);
    const days = (q: string) => {
      const { period } = read(q);
      return [period.period, period.from, period.to];
    };
    expect(read("")).toMatchObject({ basis: "accrual", by: "month", today: TODAY });
    expect(days("")).toEqual(["year", "2026-01-01", TODAY]);
    expect(read("basis=cash&by=batch")).toMatchObject({ basis: "cash", by: "batch" });
    expect(read("by=week").by).toBe("month");
    expect(days("period=last-month")).toEqual(["last-month", "2026-10-01", "2026-10-31"]);
    expect(days("period=custom&from=2026-03-05&to=2026-04-20")).toEqual(["custom", "2026-03-05", "2026-04-20"]);
    // Links from when reports were by year: that year.
    expect(days("year=2025")).toEqual(["custom", "2025-01-01", "2025-12-31"]);
    expect(days("year=2099")).toEqual(["year", "2026-01-01", TODAY]);
  });
});

describe("whose a report is", () => {
  it("is the farm's name, All farms, or a lone farm's name for the whole business", async () => {
    const owner = actor();
    await seatActors();
    expect(await reportFarm(wholeBusiness(owner.businessId))).toBe("Fowlex Farms");
    expect(await reportFarm({ businessId: owner.businessId, farmId: owner.farmId })).toBe("Fowlex Farms");
    await createFarm(owner.businessId, { name: "South site" });
    expect(await reportFarm(wholeBusiness(owner.businessId))).toBe("All farms");
    // A farm no longer working (closed since) still reads as a farm.
    expect(await reportFarm({ businessId: owner.businessId, farmId: String(new Types.ObjectId()) })).toBe("This farm");
  });
});
