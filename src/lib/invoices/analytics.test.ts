import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { invoiceAnalytics } from "./analytics";
import { lateBand } from "./rules";
import { customRange, periodRange } from "@/lib/analytics/period";
import { CollectionModel } from "@/models/collection";
import { CustomerModel } from "@/models/customer";
import { InvoiceModel } from "@/models/invoice";
import { PaymentModel } from "@/models/payment";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-28";

async function farm() {
  const businessId = new Types.ObjectId();
  const customerId = (await CustomerModel.collection.insertOne({ businessId, name: "Suya Spot", deletedAt: null }))
    .insertedId;
  const invoice = async (issueDate: string, dueDate: string, totalKobo: number, paidKobo = 0, state = "sent") =>
    (
      await InvoiceModel.collection.insertOne({
        businessId,
        customerId,
        number: `INV-${Math.random()}`,
        state,
        issueDate,
        dueDate,
        orderIds: [],
        lines: [],
        subtotalKobo: totalKobo,
        discountKobo: 0,
        vatKobo: 0,
        totalKobo,
        paidKobo,
        deletedAt: null,
      })
    ).insertedId;
  const pay = (invoiceId: Types.ObjectId, date: string, amountKobo: number) =>
    PaymentModel.collection.insertOne({
      businessId,
      invoiceId,
      customerId,
      amountKobo,
      method: "cash",
      date,
      deletedAt: null,
    });

  // November: ₦500,000 paid in full 6 days after it went out; ₦300,000 half paid; a ₦200,000 draft
  // nobody's paid towards (not billed yet).
  const a = await invoice("2026-11-02", "2026-11-16", 50_000_000, 50_000_000);
  await pay(a, "2026-11-05", 20_000_000);
  await pay(a, "2026-11-08", 30_000_000);
  const b = await invoice("2026-11-10", "2026-12-10", 30_000_000, 15_000_000);
  await pay(b, "2026-11-20", 15_000_000);
  await invoice("2026-11-25", "2026-12-09", 20_000_000, 0, "draft");
  // October's, 45 days late, with a payment in November; and a void one.
  const c = await invoice("2026-09-20", "2026-10-14", 40_000_000, 10_000_000);
  await pay(c, "2026-11-12", 10_000_000);
  await invoice("2026-10-03", "2026-10-17", 99_000_000, 0, "void");
  // Transfer accounts made this month: one paid, one waiting.
  for (const [status, amountKobo] of [
    ["paid", 15_000_000],
    ["waiting", 15_000_000],
  ] as const)
    await CollectionModel.collection.insertOne({
      businessId,
      invoiceId: b,
      kind: "transfer",
      reference: `COL-${status}-${Math.random()}`,
      amountKobo,
      status,
      createdAt: new Date("2026-11-19T10:00:00Z"),
      deletedAt: null,
    });
  return String(businessId);
}

describe("invoiceAnalytics", () => {
  it("collects in a month exactly the payments recorded that month (the plan's check)", async () => {
    const businessId = await farm();
    const a = await invoiceAnalytics(businessId, periodRange("month", TODAY), TODAY);
    const recorded = (
      await PaymentModel.find({ businessId, date: { $gte: "2026-11-01", $lte: "2026-11-30" } }).lean()
    ).reduce((n, p) => n + p.amountKobo, 0);
    expect(a.months[0].collectedKobo).toBe(recorded);
    expect(a.collectedKobo).toBe(75_000_000);
  });

  it("bills what went out, rates what of it is paid, and times how long paying took", async () => {
    const businessId = await farm();
    const a = await invoiceAnalytics(businessId, periodRange("month", TODAY), TODAY);
    // Billed: the two sent this month; not the unpaid draft.
    expect(a).toMatchObject({ billedKobo: 80_000_000, billed: 2 });
    // ₦650,000 of the ₦800,000 paid.
    expect(a.collectionRate).toBe(81.3);
    // The one cleared this month took 6 days.
    expect(a.daysToPay).toBe(6);
    expect(a.months).toEqual([{ month: "2026-11", billedKobo: 80_000_000, collectedKobo: 75_000_000 }]);
    expect(a.previous).toMatchObject({ billedKobo: 0, collectedKobo: 0, collectionRate: null, daysToPay: null });
  });

  it("says what's owed and how late, and how the transfer accounts went", async () => {
    const businessId = await farm();
    const a = await invoiceAnalytics(businessId, periodRange("month", TODAY), TODAY);
    // Half of November's ₦300,000, the draft's ₦200,000, and October's ₦300,000 still owed.
    expect(a.owedKobo).toBe(15_000_000 + 20_000_000 + 30_000_000);
    expect(a).toMatchObject({ overdueKobo: 30_000_000, overdue: 1 });
    expect(a.late).toEqual({ "1-30": 0, "31-60": 30_000_000, "61-90": 0, "90+": 0 });
    expect(a.collections).toEqual({
      paid: { count: 1, kobo: 15_000_000 },
      waiting: { count: 1, kobo: 15_000_000 },
      expired: { count: 0, kobo: 0 },
    });
  });

  it("bands lateness, and is quiet for a new farm", async () => {
    expect([1, 30, 31, 60, 61, 90, 91].map(lateBand)).toEqual([
      "1-30",
      "1-30",
      "31-60",
      "31-60",
      "61-90",
      "61-90",
      "90+",
    ]);
    const a = await invoiceAnalytics(String(oid()), periodRange("3m", TODAY), TODAY);
    expect(a).toMatchObject({ billedKobo: 0, collectedKobo: 0, owedKobo: 0, overdue: 0, collectionRate: null });
  });

  it("counts only the days chosen, in its totals and in the month's bar", async () => {
    const businessId = await farm();
    // 5 to 12 November: the ₦300,000 invoice of the 10th, and the payments of the 5th, 8th and 12th.
    const a = await invoiceAnalytics(businessId, customRange("2026-11-05", "2026-11-12", TODAY), TODAY);
    expect(a).toMatchObject({ billedKobo: 30_000_000, collectedKobo: 60_000_000 });
    expect(a.months).toEqual([{ month: "2026-11", billedKobo: 30_000_000, collectedKobo: 60_000_000 }]);
    // The transfer accounts were made on the 19th: after these days.
    expect(a.collections.paid).toEqual({ count: 0, kobo: 0 });
  });
});
