import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { getOrder, orderSums, ordersForInsights, pageOrders } from "./service";
import { actor, seatActors } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";
import { BatchModel } from "@/models/batch";
import { CustomerModel } from "@/models/customer";
import { InvoiceModel } from "@/models/invoice";
import { SalesOrderModel } from "@/models/sales-order";

setupTestDb();

const ALL = { page: 1, size: 50 };

/** A business with a batch, a customer, a walk-in customer and orders written as the database keeps them. */
async function shop() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  const businessId = new Types.ObjectId(owner.businessId);
  const batchId = oid();
  await BatchModel.collection.insertOne({
    _id: batchId,
    businessId,
    farmId: new Types.ObjectId(owner.farmId),
    code: "B-1",
  });
  const grill = oid();
  const walkIn = oid();
  await CustomerModel.collection.insertMany([
    { _id: grill, businessId, name: "The Grill", walkIn: false },
    { _id: walkIn, businessId, name: "Walk-in", walkIn: true },
  ]);
  let n = 0;
  const order = async (over: Record<string, unknown> = {}) => {
    n += 1;
    const _id = oid();
    await SalesOrderModel.collection.insertOne({
      _id,
      businessId,
      number: `SO-2026-${String(n).padStart(4, "0")}`,
      customerId: grill,
      deliveryDate: "2026-12-01",
      lines: [{ batchId, birds: 10, weightGrams: 0, priceKobo: 100_000, pricing: "perBird", weighed: true }],
      eggLines: [],
      chickLines: [],
      deliveryKobo: 0,
      totalKobo: 1_000_000,
      notes: "",
      status: "pending",
      deliveredOn: null,
      invoiceId: null,
      source: "farm",
      contact: null,
      __v: 0,
      ...over,
    });
    return String(_id);
  };
  return { owner, businessId, batchId, grill, walkIn, order };
}

const numbers = (page: { rows: { number: string }[] }) => page.rows.map((r) => r.number);

describe("a page of orders", () => {
  it("lists those still to deliver first, soonest first, then the rest newest first, across pages", async () => {
    const { owner, order } = await shop();
    await order({ deliveryDate: "2026-12-10" }); // 1: pending, later
    await order({ deliveryDate: "2026-12-05" }); // 2: pending, sooner
    await order({ status: "delivered", deliveryDate: "2026-11-01", deliveredOn: "2026-11-01" }); // 3
    await order({ status: "delivered", deliveryDate: "2026-11-20", deliveredOn: "2026-11-20" }); // 4
    await order({ status: "cancelled", deliveryDate: "2026-11-10" }); // 5
    const all = await pageOrders(owner.businessId, {}, ALL);
    expect(numbers(all)).toEqual(["SO-2026-0002", "SO-2026-0001", "SO-2026-0004", "SO-2026-0005", "SO-2026-0003"]);
    expect(all).toMatchObject({ total: 5, page: 1, size: 50 });
    // A page that starts among those to deliver and ends in the rest, and one wholly in the rest.
    expect(numbers(await pageOrders(owner.businessId, {}, { page: 1, size: 3 }))).toEqual([
      "SO-2026-0002",
      "SO-2026-0001",
      "SO-2026-0004",
    ]);
    const second = await pageOrders(owner.businessId, {}, { page: 2, size: 2 });
    expect(numbers(second)).toEqual(["SO-2026-0004", "SO-2026-0005"]);
    expect(second.total).toBe(5);
    expect(numbers(await pageOrders(owner.businessId, {}, { page: 3, size: 2 }))).toEqual(["SO-2026-0003"]);
    expect(numbers(await pageOrders(owner.businessId, {}, { page: 4, size: 2 }))).toEqual([]);
    expect((await pageOrders(owner.businessId, {}, ALL)).rows[0]).toMatchObject({
      customerName: "The Grill",
      batchCodes: expect.any(Object),
      farmIds: [owner.farmId],
    });
  });

  it("keeps a period's orders and every one still to deliver, by the day the birds went", async () => {
    const { owner, order } = await shop();
    await order({ deliveryDate: "2025-01-01" }); // pending long ago: still listed
    await order({ status: "delivered", deliveryDate: "2026-10-30", deliveredOn: "2026-11-02" }); // went in
    await order({ status: "delivered", deliveryDate: "2026-11-02", deliveredOn: "2026-10-30" }); // went before
    await order({ status: "cancelled", deliveryDate: "2026-11-15" }); // booked in
    await order({ status: "delivered", deliveryDate: "2026-12-15", deliveredOn: "2026-12-15" }); // after
    const page = await pageOrders(owner.businessId, { period: { from: "2026-11-01", to: "2026-11-30" } }, ALL);
    expect(numbers(page)).toEqual(["SO-2026-0001", "SO-2026-0004", "SO-2026-0002"]);
    expect(page.total).toBe(3);
  });

  it("filters by status, how it came in, farm, customer, batch and search, in the database", async () => {
    const { owner, walkIn, batchId, grill, order } = await shop();
    await order({ source: "online" });
    await order({ customerId: walkIn, status: "delivered", deliveredOn: "2026-12-01" });
    await order({ number: "SO-EGGS", lines: [], eggLines: [{ trays: 2, priceKobo: 300_000 }] });
    const page = (f: Parameters<typeof pageOrders>[1]) => pageOrders(owner.businessId, f, ALL).then(numbers);
    expect(await page({ status: "delivered" })).toEqual(["SO-2026-0002"]);
    expect(await page({ channel: "online" })).toEqual(["SO-2026-0001"]);
    expect(await page({ channel: "walkIn" })).toEqual(["SO-2026-0002"]);
    expect(await page({ channel: "farm" })).toEqual(["SO-EGGS"]);
    expect((await page({ farmId: owner.farmId })).sort()).toEqual(["SO-2026-0001", "SO-2026-0002"]);
    expect(await page({ farmId: String(oid()) })).toEqual([]);
    expect(await page({ customerId: String(walkIn) })).toEqual(["SO-2026-0002"]);
    expect((await page({ batchId: String(batchId) })).length).toBe(2);
    expect(await page({ q: "eggs" })).toEqual(["SO-EGGS"]);
    expect(await page({ q: "walk" })).toEqual(["SO-2026-0002"]);
    expect(await page({ q: "(" })).toEqual([]);
    expect((await page({ q: "  " })).length).toBe(3);
    // Ids that can't be one match nothing.
    for (const f of [{ customerId: "nope" }, { batchId: "nope" }, { farmId: "nope" }])
      expect(await pageOrders(owner.businessId, f, ALL)).toEqual({ rows: [], total: 0, page: 1, size: 50 });
    expect(String(grill)).toBeTruthy();
  });

  it("finds what a new invoice can bill: delivered, and on no invoice that's paid into or bills others", async () => {
    const { owner, businessId, grill, order } = await shop();
    const paid = oid();
    const shared = oid();
    const draft = oid();
    await InvoiceModel.collection.insertMany([
      { _id: paid, number: "INV-1", businessId, customerId: grill, state: "sent", paidKobo: 100, orderIds: [oid()] },
      {
        _id: shared,
        number: "INV-2",
        businessId,
        customerId: grill,
        state: "draft",
        paidKobo: 0,
        orderIds: [oid(), oid()],
      },
      { _id: draft, number: "INV-3", businessId, customerId: grill, state: "draft", paidKobo: 0, orderIds: [oid()] },
    ]);
    const delivered = { status: "delivered", deliveredOn: "2026-12-01" };
    await order(delivered); // 1: free
    await order({ ...delivered, invoiceId: paid }); // 2: locked
    await order({ ...delivered, invoiceId: shared }); // 3: locked
    await order({ ...delivered, invoiceId: draft }); // 4: on its own draft, can be billed again
    await order(); // 5: not delivered
    await order({ status: "invoiced", deliveredOn: "2026-12-01" }); // 6
    const page = await pageOrders(owner.businessId, { customerId: String(grill), billable: true }, ALL);
    expect(numbers(page).sort()).toEqual(["SO-2026-0001", "SO-2026-0004"]);
    expect((await pageOrders(owner.businessId, { billable: true }, ALL)).total).toBe(2);
  });

  it("answers nothing from another business", async () => {
    const { order } = await shop();
    await order();
    const other = actor({ email: "b@f.com" });
    await seatActors();
    expect((await pageOrders(other.businessId, {}, ALL)).total).toBe(0);
  });

  it("opens the first page of 10,000 orders in under a second", async () => {
    const { owner, businessId, batchId, grill } = await shop();
    await SalesOrderModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => ({
        businessId,
        number: `SO-${String(i).padStart(6, "0")}`,
        customerId: grill,
        deliveryDate: `2026-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`,
        lines: [{ batchId, birds: 10, weightGrams: 0, priceKobo: 100_000, pricing: "perBird", weighed: true }],
        deliveryKobo: 0,
        totalKobo: 1_000_000,
        notes: "",
        status: i % 10 === 0 ? "pending" : "delivered",
        deliveredOn: null,
        invoiceId: null,
        source: "farm",
        contact: null,
        __v: 0,
      })),
    );
    await SalesOrderModel.syncIndexes();
    const started = performance.now();
    const page = await pageOrders(owner.businessId, {}, ALL);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, size: 50 });
    expect(page.rows).toHaveLength(50);
    expect(page.rows.every((o) => o.status === "pending")).toBe(true);
    // Sorted by a column, the whole list is ordered in the database too.
    for (const sort of ["total", "date"] as const) {
      const at = performance.now();
      const sorted = await pageOrders(owner.businessId, {}, ALL, { sort, dir: -1 });
      expect(performance.now() - at).toBeLessThan(1000);
      expect(sorted.total).toBe(10_000);
    }
  }, 60_000);
});

describe("a page of orders in a column's order", () => {
  it("orders every order matching by number, day, total or status, either way", async () => {
    const { owner, order } = await shop();
    await order({ totalKobo: 300, deliveryDate: "2026-12-03" }); // 1: pending
    await order({ totalKobo: 100, status: "delivered", deliveryDate: "2026-12-09", deliveredOn: "2026-12-01" }); // 2
    await order({ totalKobo: 200, status: "cancelled", deliveryDate: "2026-12-02" }); // 3
    await order({ totalKobo: 400, status: "invoiced", deliveryDate: "2026-12-04", deliveredOn: "2026-12-05" }); // 4
    const sorted = async (sort: "number" | "date" | "total" | "status", dir: 1 | -1) =>
      numbers(await pageOrders(owner.businessId, {}, ALL, { sort, dir })).map((n) => Number(n.slice(-1)));
    expect(await sorted("number", 1)).toEqual([1, 2, 3, 4]);
    expect(await sorted("number", -1)).toEqual([4, 3, 2, 1]);
    // The day the birds went: delivered, else booked for.
    expect(await sorted("date", 1)).toEqual([2, 3, 1, 4]);
    expect(await sorted("date", -1)).toEqual([4, 1, 3, 2]);
    expect(await sorted("total", 1)).toEqual([2, 3, 1, 4]);
    expect(await sorted("total", -1)).toEqual([4, 1, 3, 2]);
    // Status in the order an order moves: pending, delivered, invoiced, cancelled.
    expect(await sorted("status", 1)).toEqual([1, 2, 4, 3]);
    expect(await sorted("status", -1)).toEqual([3, 4, 2, 1]);
  });

  it("never repeats or skips an order across pages when values tie", async () => {
    const { owner, order } = await shop();
    for (let i = 0; i < 7; i++) await order({ totalKobo: i < 5 ? 500 : 900 });
    for (const dir of [1, -1] as const) {
      const seen: string[] = [];
      for (let page = 1; page <= 3; page++)
        seen.push(...numbers(await pageOrders(owner.businessId, {}, { page, size: 3 }, { sort: "total", dir })));
      expect(seen).toHaveLength(7);
      expect(new Set(seen).size).toBe(7);
    }
  });

  it("keeps the filters and the period's rule, and counts what matches", async () => {
    const { owner, walkIn, order } = await shop();
    await order({ deliveryDate: "2025-01-01", totalKobo: 10 }); // pending long ago: still listed
    await order({ status: "delivered", deliveryDate: "2026-11-02", deliveredOn: "2026-11-02", totalKobo: 30 });
    await order({ status: "delivered", deliveryDate: "2026-12-15", deliveredOn: "2026-12-15", totalKobo: 20 });
    await order({ customerId: walkIn, status: "delivered", deliveredOn: "2026-11-03", totalKobo: 40 });
    const period = { from: "2026-11-01", to: "2026-11-30" };
    const page = await pageOrders(owner.businessId, { period }, ALL, { sort: "total", dir: -1 });
    expect(numbers(page)).toEqual(["SO-2026-0004", "SO-2026-0002", "SO-2026-0001"]);
    expect(page.total).toBe(3);
    const walkIns = await pageOrders(owner.businessId, { channel: "walkIn", period }, ALL, { sort: "date", dir: 1 });
    expect(numbers(walkIns)).toEqual(["SO-2026-0004"]);
    expect(
      await pageOrders(owner.businessId, { customerId: String(walkIn) }, ALL, { sort: "number", dir: 1 }),
    ).toMatchObject({ total: 1 });
    // Nothing matching, and an id that can't be one.
    expect((await pageOrders(owner.businessId, { q: "nobody" }, ALL, { sort: "total", dir: 1 })).total).toBe(0);
    expect((await pageOrders(owner.businessId, { batchId: "nope" }, ALL, { sort: "total", dir: 1 })).total).toBe(0);
    // Unfiltered, and another business's sorted page holds none of these.
    expect((await pageOrders(owner.businessId, {}, ALL, { sort: "status", dir: 1 })).total).toBe(4);
    const other = actor({ email: "b@f.com" });
    await seatActors();
    expect((await pageOrders(other.businessId, {}, ALL, { sort: "number", dir: 1 })).total).toBe(0);
  });
});

describe("the Sales table's totals", () => {
  /** Every page's rows added up: what the totals row must equal, however many pages there are. */
  const pagesAddUp = async (businessId: string, f: Parameters<typeof pageOrders>[1]) => {
    let birds = 0;
    let totalKobo = 0;
    for (let page = 1; ; page++) {
      const { rows } = await pageOrders(businessId, f, { page, size: 7 });
      for (const o of rows) {
        birds += o.lines.reduce((n, l) => n + l.birds, 0);
        totalKobo += o.totalKobo;
      }
      if (rows.length < 7) return { birds, totalKobo };
    }
  };

  it("are every order the filters match, across pages, not the page shown", async () => {
    const { owner, walkIn, order } = await shop();
    for (let i = 0; i < 30; i++)
      await order({
        status: i % 3 ? "delivered" : "pending",
        deliveryDate: `2026-11-${String(1 + i).padStart(2, "0")}`,
        deliveredOn: i % 3 ? `2026-11-${String(1 + i).padStart(2, "0")}` : null,
        totalKobo: 100_000 * (i + 1),
        ...(i % 4 === 0 && { customerId: walkIn }),
        lines: [{ batchId: oid(), birds: i + 1, weightGrams: 0, priceKobo: 1, pricing: "perBird", weighed: true }],
      });
    const all = await orderSums(owner.businessId, {});
    expect(all).toEqual({ birds: 465, totalKobo: 46_500_000 });
    expect(all).toEqual(await pagesAddUp(owner.businessId, {}));
    expect((await pageOrders(owner.businessId, {}, ALL)).rows.length).toBe(30);
    for (const f of [
      { status: "delivered" as const },
      { channel: "walkIn" as const },
      { period: { from: "2026-11-10", to: "2026-11-20" } },
      { q: "SO-2026-001" },
    ]) {
      const sums = await orderSums(owner.businessId, f);
      expect(sums).toEqual(await pagesAddUp(owner.businessId, f));
      expect(sums.birds).toBeLessThan(465);
    }
    // A period keeps every order still to deliver, as the list does.
    const period = await orderSums(owner.businessId, { period: { from: "2026-12-01", to: "2026-12-31" } });
    expect(period.birds).toBe([1, 4, 7, 10, 13, 16, 19, 22, 25, 28].reduce((n, b) => n + b, 0));
  });

  it("are nothing for an id that can't be, or another business's orders", async () => {
    const { order } = await shop();
    await order();
    expect(await orderSums(actor({ email: "b@f.com" }).businessId, {})).toEqual({ birds: 0, totalKobo: 0 });
    expect(await orderSums(String(oid()), { customerId: "nope" })).toEqual({ birds: 0, totalKobo: 0 });
  });
});

describe("one order", () => {
  it("opens by its id, only in its own business", async () => {
    const { owner, order } = await shop();
    const id = await order();
    expect(await getOrder(owner.businessId, id)).toMatchObject({ id, number: "SO-2026-0001" });
    expect(await getOrder(owner.businessId, "nope")).toBeNull();
    expect(await getOrder(owner.businessId, String(oid()))).toBeNull();
    const other = actor({ email: "b@f.com" });
    await seatActors();
    expect(await getOrder(other.businessId, id)).toBeNull();
  });
});

describe("the orders the Sales figures need", () => {
  it("are those delivered in the days asked, and every one still to deliver", async () => {
    const { owner, order } = await shop();
    await order({ deliveryDate: "2024-01-01" }); // pending: in
    await order({ status: "delivered", deliveryDate: "2026-11-01", deliveredOn: "2026-11-03" }); // in
    await order({ status: "invoiced", deliveryDate: "2026-11-05", deliveredOn: null }); // in, by its day
    await order({ status: "delivered", deliveryDate: "2026-01-01", deliveredOn: "2026-01-01" }); // before
    await order({ status: "cancelled", deliveryDate: "2026-11-05" }); // never sold
    const got = await ordersForInsights(owner.businessId, { from: "2026-10-01", to: "2026-11-30" });
    expect(got.map((o) => o.status).sort()).toEqual(["delivered", "invoiced", "pending"]);
    expect(got.find((o) => o.status === "delivered")).toEqual({
      customerId: expect.any(String),
      status: "delivered",
      deliveryDate: "2026-11-01",
      deliveredOn: "2026-11-03",
      totalKobo: 1_000_000,
      deliveryKobo: 0,
      source: "farm",
      lines: [{ birds: 10, weightGrams: 0, priceKobo: 100_000, pricing: "perBird" }],
    });
  });
});
