import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { EXPENSE_SORTS } from "./rules";
import { expensesForInsights, listExpenses, pageExpenses } from "./service";
import { ExpenseModel } from "@/models/expense";
import { SupplierModel } from "@/models/supplier";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const oid = (id: string) => new Types.ObjectId(id);

/** A business with expenses written straight into the collection, as many as a test needs. */
async function business() {
  const me = actor({ email: "a@f.com" });
  await seatActors();
  let n = 0;
  const row = (fields: Record<string, unknown> = {}) => {
    n += 1;
    return {
      businessId: oid(me.businessId),
      farmId: oid(me.farmId),
      number: `EXP-2026-${String(n).padStart(5, "0")}`,
      date: "2026-12-01",
      category: "feed",
      description: "",
      payeeName: "",
      notes: "",
      supplierId: null,
      batchId: null,
      lines: [],
      amountKobo: 10_000,
      method: "cash",
      paymentStatus: "paid",
      approval: "approved",
      createdAt: new Date(Date.UTC(2026, 11, 1, 0, 0, n)),
      deletedAt: null,
      ...fields,
    };
  };
  const add = (rows: Record<string, unknown>[]) => ExpenseModel.collection.insertMany(rows.map(row));
  return { me, add };
}

const ask = (page = 1, size = 50) => ({ page, size });

describe("a page of expenses", () => {
  it("reads one page, newest first, with the total and what all of them come to", async () => {
    const { me, add } = await business();
    await add(
      Array.from({ length: 7 }, (_, i) => ({
        date: `2026-12-0${i + 1}`,
        amountKobo: (i + 1) * 100,
        description: `#${i}`,
      })),
    );
    const first = await pageExpenses(me.businessId, {}, ask(1, 3));
    expect(first).toMatchObject({ total: 7, page: 1, size: 3, amountKobo: 2_800 });
    expect(first.rows.map((e) => e.date)).toEqual(["2026-12-07", "2026-12-06", "2026-12-05"]);
    const last = await pageExpenses(me.businessId, {}, ask(3, 3));
    expect(last.rows.map((e) => e.date)).toEqual(["2026-12-01"]);
    expect((await pageExpenses(me.businessId, {}, ask(4, 3))).rows).toEqual([]);
  });

  it("orders a day's expenses by when they were recorded, latest first", async () => {
    const { me, add } = await business();
    await add([{ description: "first" }, { description: "second" }]);
    expect((await pageExpenses(me.businessId, {}, ask())).rows.map((e) => e.description)).toEqual(["second", "first"]);
  });

  it("filters the period, what it shows, its category, batch and farm in the database", async () => {
    const { me, add } = await business();
    const batch = String(new Types.ObjectId());
    const otherFarm = String(new Types.ObjectId());
    await add([
      { date: "2026-11-30", description: "before" },
      { description: "paid feed" },
      { description: "owed fuel", category: "transport", paymentStatus: "unpaid" },
      { description: "sending", paymentStatus: "paying" },
      { description: "waiting", approval: "pending", paymentStatus: "unpaid" },
      { description: "old, approved", approval: undefined },
      { description: "for a batch", batchId: oid(batch) },
      { description: "shared", farmId: null },
      { description: "other farm", farmId: oid(otherFarm) },
    ]);
    const words = async (f: Parameters<typeof pageExpenses>[1]) =>
      (await pageExpenses(me.businessId, { from: "2026-12-01", to: "2026-12-31", ...f }, ask())).rows
        .map((e) => e.description)
        .sort();
    expect(await words({})).not.toContain("before");
    expect(await words({ show: "owed" })).toEqual(["owed fuel", "sending", "waiting"]);
    expect(await words({ show: "paid" })).not.toContain("owed fuel");
    expect(await words({ show: "waiting" })).toEqual(["waiting"]);
    expect(await words({ show: "approved" })).toContain("old, approved");
    expect(await words({ show: "approved" })).not.toContain("waiting");
    expect(await words({ category: "transport" })).toEqual(["owed fuel"]);
    expect(await words({ batch })).toEqual(["for a batch"]);
    expect(await words({ batch: "shared" })).not.toContain("for a batch");
    expect(await words({ farm: "shared" })).toEqual(["shared"]);
    expect(await words({ farm: otherFarm })).toEqual(["other farm"]);
  });

  it("searches the number, words, category and supplier names, every word", async () => {
    const { me, add } = await business();
    const [mill] = await SupplierModel.collection
      .insertMany([{ businessId: oid(me.businessId), name: "Ibadan Feed Mill", deletedAt: null }])
      .then((r) => Object.values(r.insertedIds));
    await add([
      { description: "Starter bags", notes: "from the market" },
      { description: "Diesel", category: "transport", payeeName: "Tunde" },
      { description: "Grower", supplierId: mill },
      { description: "a.b (odd)" },
    ]);
    const found = async (q: string) =>
      (await pageExpenses(me.businessId, { q }, ask())).rows.map((e) => e.description).sort();
    expect(await found("starter MARKET")).toEqual(["Starter bags"]);
    expect(await found("tunde")).toEqual(["Diesel"]);
    expect(await found("transport")).toEqual(["Diesel"]);
    expect(await found("ibadan")).toEqual(["Grower"]);
    expect(await found("EXP-2026-00001")).toEqual(["Starter bags"]);
    expect(await found("(odd)")).toEqual(["a.b (odd)"]);
    expect(await found("starter diesel")).toEqual([]);
  });

  it("names the period's categories and batches for the filters, whatever the filters", async () => {
    const { me, add } = await business();
    const batch = new Types.ObjectId();
    await add([
      { category: "transport", date: "2026-11-01" },
      { category: "feed", batchId: batch },
      { category: "drugs" },
    ]);
    const page = await pageExpenses(me.businessId, { from: "2026-12-01", to: "2026-12-31", category: "feed" }, ask());
    expect(page.used).toEqual({ categories: ["drugs", "feed"], batches: [String(batch)] });
    expect(page.total).toBe(1);
  });

  it("finds nothing for an id that can't be one, and never another business's", async () => {
    const { me, add } = await business();
    await add([{}]);
    for (const f of [{ supplierId: "nope" }, { batch: "nope" }, { farm: "nope" }])
      expect(await pageExpenses(me.businessId, f, ask())).toMatchObject({ rows: [], total: 0, amountKobo: 0 });
    expect((await pageExpenses(String(new Types.ObjectId()), {}, ask())).total).toBe(0);
  });

  it("orders the whole list by a column, either way, before it pages", async () => {
    const { me, add } = await business();
    await add([
      { date: "2026-12-03", amountKobo: 500, paidOn: "2026-12-04" },
      { date: "2026-12-01", amountKobo: 900, paidOn: null, paymentStatus: "unpaid" },
      { date: "2026-12-02", amountKobo: 100, paidOn: "2026-12-02" },
    ]);
    const order = async (sort: (typeof EXPENSE_SORTS)[number], dir: 1 | -1, field: "date" | "number" | "amountKobo") =>
      (await pageExpenses(me.businessId, { sort: { sort, dir } }, ask())).rows.map((e) => e[field]);
    expect(await order("date", 1, "date")).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect(await order("date", -1, "date")).toEqual(["2026-12-03", "2026-12-02", "2026-12-01"]);
    expect(await order("amount", 1, "amountKobo")).toEqual([100, 500, 900]);
    expect(await order("amount", -1, "amountKobo")).toEqual([900, 500, 100]);
    expect(await order("number", 1, "number")).toEqual(["EXP-2026-00001", "EXP-2026-00002", "EXP-2026-00003"]);
    expect(await order("number", -1, "number")).toEqual(["EXP-2026-00003", "EXP-2026-00002", "EXP-2026-00001"]);
    // Not paid yet sorts before any day going up, after going down.
    expect(await order("paidOn", 1, "amountKobo")).toEqual([900, 100, 500]);
    expect(await order("paidOn", -1, "amountKobo")).toEqual([500, 100, 900]);
    // The page only: the second page of the amounts, high to low.
    const second = await pageExpenses(me.businessId, { sort: { sort: "amount", dir: -1 } }, ask(2, 2));
    expect(second.rows.map((e) => e.amountKobo)).toEqual([100]);
  });

  it("pages through expenses that tie, each once", async () => {
    const { me, add } = await business();
    await add(
      Array.from({ length: 25 }, (_, i) => ({ description: `#${i}`, createdAt: new Date(Date.UTC(2026, 11, 1)) })),
    );
    for (const sort of [
      undefined,
      { sort: "amount" as const, dir: 1 as const },
      { sort: "date" as const, dir: -1 as const },
    ]) {
      const seen: string[] = [];
      for (let page = 1; page <= 3; page++)
        seen.push(...(await pageExpenses(me.businessId, { sort }, ask(page, 10))).rows.map((e) => e.id));
      expect(new Set(seen).size).toBe(25);
    }
  });

  it("opens the first page of 10,000 expenses in under a second", async () => {
    const { me, add } = await business();
    await add(
      Array.from({ length: 10_000 }, (_, i) => ({
        date: `2026-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`,
        category: i % 3 ? "feed" : "transport",
        paymentStatus: i % 4 ? "paid" : "unpaid",
      })),
    );
    await ExpenseModel.syncIndexes();
    const started = performance.now();
    const page = await pageExpenses(me.businessId, {}, ask());
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, size: 50, amountKobo: 100_000_000 });
    expect(page.rows).toHaveLength(50);
  }, 60_000);
});

describe("whole sets of expenses", () => {
  it("narrows to days, a supplier or chosen ones", async () => {
    const { me, add } = await business();
    const supplier = new Types.ObjectId();
    const { insertedIds } = await add([
      { date: "2026-11-15", description: "november" },
      { description: "december", supplierId: supplier },
      { date: "2026-12-20", description: "later" },
    ]);
    const ids = Object.values(insertedIds).map(String);
    const of = async (f: Parameters<typeof listExpenses>[1]) =>
      (await listExpenses(me.businessId, f)).map((e) => e.description);
    expect(await of({ from: "2026-12-01", to: "2026-12-10" })).toEqual(["december"]);
    expect(await of({ from: "2026-12-01" })).toEqual(["later", "december"]);
    expect(await of({ to: "2026-11-30" })).toEqual(["november"]);
    expect(await of({ supplierId: String(supplier) })).toEqual(["december"]);
    expect(await of({ ids: [ids[0], ids[2], "nope"] })).toEqual(["later", "november"]);
    expect(await of({ ids: [] })).toEqual([]);
  });

  it("gives the analytics the periods they compare and what's still owed or waiting, not everything", async () => {
    const { me, add } = await business();
    await add([
      { date: "2025-01-01", description: "long ago, paid" },
      { date: "2025-01-02", description: "long ago, owed", paymentStatus: "unpaid" },
      { date: "2025-01-03", description: "long ago, waiting", approval: "pending" },
      { date: "2025-01-04", description: "long ago, rejected", approval: "rejected", paymentStatus: "unpaid" },
      { date: "2026-10-15", description: "last month" },
      { date: "2026-11-15", description: "period before" },
      { date: "2026-12-10", description: "this period" },
    ]);
    const period = { from: "2026-12-01", to: "2026-12-31", previous: { from: "2026-11-01", to: "2026-11-30" } };
    const got = (await expensesForInsights(me.businessId, period, "2026-11-20")).map((e) => e.description).sort();
    expect(got).toEqual(["last month", "long ago, owed", "long ago, waiting", "period before", "this period"]);
    // January: last month is December of the year before.
    const january = { from: "2027-01-01", to: "2027-01-31", previous: { from: "2026-12-01", to: "2026-12-31" } };
    expect((await expensesForInsights(me.businessId, january, "2027-01-05")).map((e) => e.description)).toContain(
      "this period",
    );
  });
});
