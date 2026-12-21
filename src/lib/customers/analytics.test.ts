import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { customerAnalytics, customerListOf, customerSums, pageCustomerRows } from "./analytics";
import { createCustomer } from "./service";
import { periodRange } from "@/lib/analytics/period";
import { income } from "@/lib/finance/pnl";
import { InvoiceModel } from "@/models/invoice";
import { PaymentModel } from "@/models/payment";
import { CustomerModel } from "@/models/customer";
import { SalesOrderModel } from "@/models/sales-order";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-28";

async function farm() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  const businessId = new Types.ObjectId(owner.businessId);
  const grill = await createCustomer(owner, { name: "The Grill Lounge", type: "lounge" });
  const bukka = await createCustomer(owner, { name: "Bukka Hut", type: "restaurant" });
  const quiet = await createCustomer(owner, { name: "Quiet Hotel", type: "hotel" });
  const invoice = async (
    customerId: string,
    issueDate: string,
    totalKobo: number,
    extra: Record<string, unknown> = {},
  ) =>
    (
      await InvoiceModel.collection.insertOne({
        businessId,
        customerId: new Types.ObjectId(customerId),
        number: `INV-${Math.random()}`,
        state: "sent",
        issueDate,
        dueDate: extra.dueDate ?? issueDate,
        orderIds: [],
        subtotalKobo: totalKobo,
        discountKobo: 0,
        vatKobo: 0,
        totalKobo,
        paidKobo: 0,
        deletedAt: null,
        ...extra,
      })
    ).insertedId;
  const order = (customerId: string, deliveryDate: string, birds: number, totalKobo: number, status = "invoiced") =>
    SalesOrderModel.collection.insertOne({
      businessId,
      customerId: new Types.ObjectId(customerId),
      number: `SO-${Math.random()}`,
      status,
      deliveryDate,
      lines: [{ batchId: new Types.ObjectId(), birds, weightGrams: 0, priceKobo: 700_000, pricing: "perBird" }],
      totalKobo,
      deletedAt: null,
    });
  const pay = (invoiceId: Types.ObjectId, customerId: string, date: string, amountKobo: number) =>
    PaymentModel.collection.insertOne({
      businessId,
      invoiceId,
      customerId: new Types.ObjectId(customerId),
      amountKobo,
      method: "cash",
      date,
      deletedAt: null,
    });

  // The Grill: a regular since August. November: two orders, ₦1,400,000 invoiced, ₦300,000 of
  // it VAT-free; one invoice paid in full 6 days after it went out.
  await invoice(grill.id, "2026-08-10", 30_000_000, { paidKobo: 30_000_000 });
  const paid = await invoice(grill.id, "2026-11-02", 70_000_000, { paidKobo: 70_000_000 });
  await pay(paid, grill.id, "2026-11-08", 70_000_000);
  await invoice(grill.id, "2026-11-20", 75_000_000, { vatKobo: 5_000_000, dueDate: "2026-12-04" });
  await order(grill.id, "2026-11-02", 100, 70_000_000);
  await order(grill.id, "2026-11-20", 100, 75_000_000);
  // Bukka: new this month, ₦350,000 overdue since the 10th; a cancelled order doesn't count.
  await invoice(bukka.id, "2026-11-03", 35_000_000, { dueDate: "2026-11-10" });
  await order(bukka.id, "2026-11-03", 50, 35_000_000);
  await order(bukka.id, "2026-11-25", 10, 7_000_000, "cancelled");
  // A draft nobody paid towards isn't income.
  await invoice(bukka.id, "2026-11-26", 9_000_000, { state: "draft" });
  // October, for the period before: the Grill only.
  await invoice(grill.id, "2026-10-05", 40_000_000, { paidKobo: 40_000_000 });
  await order(grill.id, "2026-10-05", 60, 40_000_000);
  return { owner, grill, bukka, quiet };
}

describe("customerAnalytics", () => {
  it("adds up to invoiced sales, and says who's new, who owes and how fast they pay", async () => {
    const { owner, grill, bukka, quiet } = await farm();
    const period = periodRange("month", TODAY);
    const a = await customerAnalytics(owner.businessId, period, TODAY);

    // The plan's check: the customers' totals are the period's invoiced sales.
    const sales = await income(
      { businessId: owner.businessId, farmId: null },
      { from: period.from, to: period.to },
      "accrual",
    );
    expect(a.top.reduce((n, r) => n + r.boughtKobo, 0)).toBe(sales.totalKobo);
    expect(a.totals.boughtKobo).toBe(sales.totalKobo);
    expect(a.customers).toBe(3);
    expect(a.top).toEqual(
      expect.arrayContaining([
        { id: grill.id, name: "The Grill Lounge", boughtKobo: 140_000_000 },
        { id: bukka.id, name: "Bukka Hut", boughtKobo: 35_000_000 },
      ]),
    );
    expect(a.top).toHaveLength(2);
    expect(a.byType).toMatchObject({ lounge: 140_000_000, restaurant: 35_000_000, hotel: 0 });
    // Past due first.
    expect(a.owing).toEqual([
      {
        id: bukka.id,
        name: "Bukka Hut",
        owesKobo: 44_000_000,
        overdueKobo: 35_000_000,
        daysToPay: null,
        oldest: "0-30",
      },
      { id: grill.id, name: "The Grill Lounge", owesKobo: 75_000_000, overdueKobo: 0, daysToPay: 6, oldest: "0-30" },
    ]);

    // The list: a page of customers, each with their figures.
    const page = await pageCustomerRows(owner.businessId, {}, { page: 1, size: 50 }, period, TODAY);
    expect(page).toMatchObject({ total: 3, page: 1, size: 50 });
    const row = (id: string) => page.rows.find((r) => r.id === id)!;
    expect(row(grill.id)).toMatchObject({
      boughtKobo: 140_000_000, // ₦700,000 + ₦750,000 less ₦50,000 VAT
      orders: 2,
      birds: 200,
      averageOrderKobo: 72_500_000,
      daysToPay: 6,
      owesKobo: 75_000_000,
      overdueKobo: 0,
      oldest: "0-30",
      lastOrder: "2026-11-20",
      isNew: false,
    });
    expect(row(bukka.id)).toMatchObject({
      boughtKobo: 35_000_000,
      orders: 1,
      daysToPay: null,
      owesKobo: 44_000_000,
      overdueKobo: 35_000_000,
      // The cancelled order isn't their last.
      lastOrder: "2026-11-03",
      isNew: true,
    });
    expect(row(quiet.id)).toMatchObject({ boughtKobo: 0, orders: 0, owesKobo: 0, oldest: null, lastOrder: null });

    // Show: who owes, who owes past due, who bought in the period; with the other filters.
    const shown = async (show: "owes" | "overdue" | "bought", more = {}) =>
      (await pageCustomerRows(owner.businessId, { show, ...more }, { page: 1, size: 50 }, period, TODAY)).rows.map(
        (r) => r.name,
      );
    expect(await shown("owes")).toEqual(["Bukka Hut", "The Grill Lounge"]);
    expect(await shown("overdue")).toEqual(["Bukka Hut"]);
    expect(await shown("bought")).toEqual(["Bukka Hut", "The Grill Lounge"]);
    expect(await shown("bought", { type: "lounge" })).toEqual(["The Grill Lounge"]);
    expect(await shown("owes", { q: "quiet" })).toEqual([]);
    const second = await pageCustomerRows(owner.businessId, {}, { page: 2, size: 2 }, period, TODAY);
    expect(second.rows.map((r) => r.name)).toEqual(["The Grill Lounge"]);

    expect(a.totals).toMatchObject({
      buying: 2,
      newCustomers: 1,
      orders: 3,
      averageOrderKobo: 60_000_000,
      daysToPay: 6,
      owesKobo: 119_000_000,
      overdueKobo: 35_000_000,
    });
    // October to the 28th: the Grill alone.
    expect(a.previous).toMatchObject({ boughtKobo: 40_000_000, buying: 1, newCustomers: 0, orders: 1 });
    expect(a.months).toEqual([{ month: "2026-11", newCustomers: 1, returning: 1, boughtKobo: 175_000_000 }]);
  });

  it("is empty for a farm with no customers", async () => {
    const empty = actor();
    await seatActors();
    const a = await customerAnalytics(empty.businessId, periodRange("3m", TODAY), TODAY);
    // Nothing at all: reading made no walk-in account either.
    expect(a).toMatchObject({ customers: 0, top: [], owing: [] });
    expect(a.totals).toMatchObject({ boughtKobo: 0, buying: 0, averageOrderKobo: null, daysToPay: null });
    expect(a.months).toHaveLength(3);
  });

  it("opens the first page of 10,000 customers, with their figures, in under a second", async () => {
    const { owner } = await farm();
    await CustomerModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => ({
        businessId: new Types.ObjectId(owner.businessId),
        name: `Customer ${String(i).padStart(5, "0")}`,
        type: "restaurant",
        contactName: "",
        phone: "",
        email: "",
        address: "",
        creditLimitKobo: null,
        termsDays: 7,
        notes: "",
        status: "active",
        userId: null,
        walkIn: false,
        deletedAt: null,
        __v: 0,
      })),
    );
    await CustomerModel.syncIndexes();
    const period = periodRange("month", TODAY);
    const started = performance.now();
    const page = await pageCustomerRows(owner.businessId, { status: "active" }, { page: 1, size: 50 }, period, TODAY);
    const owes = await pageCustomerRows(owner.businessId, { show: "owes" }, { page: 1, size: 50 }, period, TODAY);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_003, size: 50 });
    expect(page.rows).toHaveLength(50);
    expect(owes.total).toBe(2);
  }, 60_000);
});

describe("the customer list's totals", () => {
  /** Every page's rows added up, a customer at a time: what the totals row must equal. */
  const pagesAddUp = async (businessId: string, f: Parameters<typeof customerSums>[1], period: never) => {
    const sums = { boughtKobo: 0, orders: 0, owesKobo: 0 };
    for (let page = 1; ; page++) {
      const { rows } = await pageCustomerRows(businessId, f, { page, size: 1 }, period, TODAY);
      for (const r of rows) {
        sums.boughtKobo += r.boughtKobo;
        sums.orders += r.orders;
        sums.owesKobo += r.owesKobo;
      }
      if (!rows.length) return sums;
    }
  };

  it("are every customer the filters match, across pages, worked out as each row is", async () => {
    const { owner } = await farm();
    const period = periodRange("month", TODAY) as never;
    const all = await customerSums(owner.businessId, {}, period, TODAY);
    // November: ₦1,450,000 + ₦350,000 invoiced, less ₦50,000 VAT; three orders delivered; ₦1,190,000 owed
    // (the unpaid draft too, as each row counts it).
    expect(all).toEqual({ boughtKobo: 175_000_000, orders: 3, owesKobo: 119_000_000 });
    expect(all).toEqual(await pagesAddUp(owner.businessId, {}, period));
    for (const f of [
      { type: "restaurant" as const },
      { q: "grill" },
      { show: "owes" as const },
      { show: "overdue" as const },
    ])
      expect(await customerSums(owner.businessId, f, period, TODAY)).toEqual(
        await pagesAddUp(owner.businessId, f, period),
      );
    expect(await customerSums(owner.businessId, { type: "hotel" }, period, TODAY)).toEqual({
      boughtKobo: 0,
      orders: 0,
      owesKobo: 0,
    });
  });
});

describe("the customer list's address", () => {
  it("reads the screen's filters and order: active unless asked, anything that can't be left out", () => {
    expect(customerListOf({})).toEqual({
      status: "active",
      type: undefined,
      show: undefined,
      q: undefined,
      sort: undefined,
    });
    expect(
      customerListOf({ status: "all", type: "hotel", show: "owes", q: "grill", sort: "terms", dir: "desc" }),
    ).toEqual({ status: undefined, type: "hotel", show: "owes", q: "grill", sort: { sort: "terms", dir: -1 } });
    expect(customerListOf({ status: "archived", type: "spaceship", show: "rich", sort: "owes" })).toEqual({
      status: "archived",
      type: undefined,
      show: undefined,
      q: undefined,
      sort: undefined,
    });
  });
});
