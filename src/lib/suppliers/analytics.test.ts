import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { askSupplierFilters, readSupplierFilters, supplierAnalytics, supplierList } from "./analytics";
import { supplierCsvHeader, supplierCsvLine } from "./csv";
import { createSupplier } from "./service";
import { SupplierModel } from "@/models/supplier";
import { periodRange } from "@/lib/analytics/period";
import { supplierBalances } from "@/lib/expenses/service";
import { ExpenseModel } from "@/models/expense";
import { InventoryItemModel } from "@/models/inventory-item";
import { PayoutModel } from "@/models/payout";
import { actor, seatActors } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-28";

async function farm() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  const farmId = new Types.ObjectId(owner.farmId);
  const businessId = new Types.ObjectId(owner.businessId);
  const mill = await createSupplier(owner, { name: "Top Feeds", supplies: ["feed"] });
  const hatchery = await createSupplier(owner, { name: "Amo Hatchery", supplies: ["chicks"] });
  const vet = await createSupplier(owner, { name: "Vet Plus", supplies: ["drugs"] });
  const feed = await InventoryItemModel.collection.insertOne({
    farmId,
    businessId,
    name: "Starter",
    nameKey: "starter",
    category: "feed",
    unit: "bag",
    unitKg: 25,
    deletedAt: null,
  });
  const buy = (
    supplierId: string,
    date: string,
    amountKobo: number,
    paymentStatus = "paid",
    extra: Record<string, unknown> = {},
  ) =>
    ExpenseModel.collection.insertOne({
      farmId,
      businessId,
      supplierId: new Types.ObjectId(supplierId),
      number: `EXP-${Math.random()}`,
      category: "feed",
      date,
      amountKobo,
      approval: "approved",
      paymentStatus,
      paidOn: paymentStatus === "paid" ? date : null,
      lines: [],
      deletedAt: null,
      createdAt: new Date(`${date}T10:00:00Z`),
      ...extra,
    });
  const line = (unitCostKobo: number) => ({ lines: [{ itemId: feed.insertedId, quantity: 10, unitCostKobo }] });
  // Top Feeds: feed went from ₦18,000 to ₦19,800 a bag (+10%). One bill unpaid since 1 November.
  await buy(mill.id, "2026-10-04", 18_000_000, "paid", line(1_800_000));
  await buy(mill.id, "2026-11-01", 19_800_000, "unpaid", line(1_980_000));
  await buy(mill.id, "2026-11-15", 9_900_000, "paid", line(1_980_000));
  // Amo: chicks this month, a payout on its way.
  await buy(hatchery.id, "2026-11-10", 85_000_000, "paying");
  // Vet Plus: a rejected bill isn't owed or spent; a failed payout is owed again.
  await buy(vet.id, "2026-11-12", 4_000_000, "unpaid", { approval: "rejected" });
  await buy(vet.id, "2026-11-20", 1_500_000, "failed");
  await PayoutModel.collection.insertOne({
    businessId,
    supplierId: new Types.ObjectId(hatchery.id),
    expenseId: new Types.ObjectId(),
    reference: `PAY-${Math.random()}`,
    amountKobo: 85_000_000,
    status: "pending",
    createdAt: new Date("2026-11-11T09:00:00Z"),
    deletedAt: null,
  });
  return { owner, mill, hatchery, vet };
}

describe("supplierAnalytics", () => {
  it("owes exactly the unpaid purchases (the plan's check), and sees spend, prices and payouts", async () => {
    const { owner, mill, hatchery, vet } = await farm();
    const a = await supplierAnalytics(owner.businessId, periodRange("month", TODAY), TODAY);

    // Owed to suppliers equals unpaid purchases: the same sum the expenses keep.
    const balances = await supplierBalances(owner.businessId);
    expect(a.owedKobo).toBe([...balances.values()].reduce((n, b) => n + b.owedKobo, 0));
    expect(a.owedKobo).toBe(19_800_000 + 1_500_000);
    expect(a.sendingKobo).toBe(85_000_000);

    const list = await supplierList(owner.businessId, {
      period: periodRange("month", TODAY),
      today: TODAY,
      money: true,
      filters: {},
      ask: { page: 1, size: 50 },
    });
    const row = (id: string) => list.rows.find((r) => r.id === id)!;
    expect(row(mill.id)).toMatchObject({
      spentKobo: 29_700_000,
      purchases: 2,
      paidKobo: 9_900_000,
      owedKobo: 19_800_000,
      oldestDays: 27,
      lastPurchase: "2026-11-15",
    });
    expect(row(hatchery.id)).toMatchObject({
      spentKobo: 85_000_000,
      owedKobo: 0,
      sendingKobo: 85_000_000,
      oldestDays: null,
    });
    expect(row(vet.id)).toMatchObject({ spentKobo: 1_500_000, purchases: 1, owedKobo: 1_500_000 });

    // November against October to the 28th.
    expect(a).toMatchObject({
      spentKobo: 116_200_000,
      previousSpentKobo: 18_000_000,
      purchases: 4,
      previousPurchases: 1,
      paidKobo: 9_900_000,
      previousPaidKobo: 18_000_000,
    });
    // Each supplier gets a series, biggest first; their months add up to the spend.
    expect(a.series.map((s) => s.label)).toEqual(["Amo Hatchery", "Top Feeds", "Vet Plus"]);
    expect(a.months[0][mill.id]).toBe(29_700_000);

    // Feed: ₦19,800 a bag now, up 10% on the ₦18,000 paid before November.
    expect(a.prices).toEqual([
      expect.objectContaining({
        name: "Starter",
        latestKobo: 1_980_000,
        latestOn: "2026-11-15",
        supplierName: "Top Feeds",
        previousKobo: 1_800_000,
        changePct: 10,
      }),
    ]);
    expect(a.payouts).toEqual([
      expect.objectContaining({
        supplierName: "Amo Hatchery",
        amountKobo: 85_000_000,
        status: "pending",
        on: "2026-11-11",
      }),
    ]);
  });

  it("prices items bought once or from no supplier, sorts by the biggest move, and names removed suppliers", async () => {
    const owner = actor({ email: "a@f.com" });
    await seatActors();
    const farmId = new Types.ObjectId(owner.farmId);
    const businessId = new Types.ObjectId(owner.businessId);
    const idle = await createSupplier(owner, { name: "Never Used", supplies: ["other"] });
    const item = async (name: string) =>
      (
        await InventoryItemModel.collection.insertOne({
          farmId,
          businessId,
          name,
          nameKey: name.toLowerCase(),
          category: "medication",
          unit: "bottle",
          deletedAt: null,
        })
      ).insertedId;
    const [a, b, c] = [await item("Amprolium"), await item("Bleach"), await item("Charcoal")];
    const bought = (date: string, itemId: Types.ObjectId, unitCostKobo: number) =>
      ExpenseModel.collection.insertOne({
        farmId,
        businessId,
        supplierId: null,
        number: `EXP-${Math.random()}`,
        category: "medication",
        date,
        amountKobo: unitCostKobo,
        approval: "approved",
        paymentStatus: "paid",
        paidOn: date,
        lines: [{ itemId, quantity: 1, unitCostKobo }],
        deletedAt: null,
        createdAt: new Date(`${date}T10:00:00Z`),
      });
    // Amprolium up 50%, Bleach down 20%, Charcoal bought only this month: no before to compare.
    await bought("2026-10-01", a, 100_000);
    await bought("2026-11-10", a, 150_000);
    await bought("2026-10-01", b, 100_000);
    await bought("2026-11-10", b, 80_000);
    await bought("2026-11-12", c, 50_000);
    await PayoutModel.collection.insertOne({
      businessId,
      supplierId: new Types.ObjectId(),
      expenseId: new Types.ObjectId(),
      reference: "PAY-GONE",
      amountKobo: 10_000,
      status: "success",
      createdAt: new Date("2026-11-11T09:00:00Z"),
      deletedAt: null,
    });
    const r = await supplierAnalytics(owner.businessId, periodRange("month", TODAY), TODAY);
    expect(r.prices.map((p) => [p.name, p.changePct, p.supplierName])).toEqual([
      ["Amprolium", 50, ""],
      ["Bleach", -20, ""],
      ["Charcoal", null, ""],
    ]);
    const list = await supplierList(owner.businessId, {
      period: periodRange("month", TODAY),
      today: TODAY,
      money: true,
      filters: {},
      ask: { page: 1, size: 50 },
    });
    expect(list.rows.find((x) => x.id === idle.id)).toMatchObject({
      purchases: 0,
      lastPurchase: null,
      oldestDays: null,
    });
    expect(r).toMatchObject({ used: 0, onList: 1, biggest: [], owing: [] });
    expect(r.payouts).toEqual([expect.objectContaining({ supplierName: "A removed supplier", status: "success" })]);
  });

  it("puts the rest together past six suppliers, and is quiet for a new farm", async () => {
    const owner = actor({ email: "a@f.com" });
    await seatActors();
    for (let i = 0; i < 7; i++) {
      const s = await createSupplier(owner, { name: `Supplier ${i}`, supplies: ["other"] });
      await ExpenseModel.collection.insertOne({
        farmId: new Types.ObjectId(owner.farmId),
        businessId: new Types.ObjectId(owner.businessId),
        supplierId: new Types.ObjectId(s.id),
        number: `EXP-${i}`,
        category: "other",
        date: "2026-11-05",
        amountKobo: (i + 1) * 100_000,
        approval: "approved",
        paymentStatus: "paid",
        paidOn: "2026-11-05",
        deletedAt: null,
      });
    }
    const a = await supplierAnalytics(owner.businessId, periodRange("month", TODAY), TODAY);
    expect(a.series).toHaveLength(6);
    expect(a.series.at(-1)).toEqual({ key: "other", label: "Everyone else" });
    // Suppliers 0 and 1 (₦1,000 and ₦2,000) share the last slot.
    expect(a.months[0].other).toBe(300_000);

    const quiet = await supplierAnalytics(String(oid()), periodRange("month", TODAY), TODAY);
    expect(quiet).toMatchObject({ onList: 0, used: 0, spentKobo: 0, owedKobo: 0, series: [], prices: [], payouts: [] });
  });

  it("ranks the biggest and the oldest owed from the database, not from every supplier", async () => {
    const { owner, mill, hatchery, vet } = await farm();
    const a = await supplierAnalytics(owner.businessId, periodRange("month", TODAY), TODAY);
    expect(a.biggest.map((b) => [b.id, b.spentKobo])).toEqual([
      [hatchery.id, 85_000_000],
      [mill.id, 29_700_000],
      [vet.id, 1_500_000],
    ]);
    expect(a.owing.map((o) => [o.name, o.owedKobo, o.sendingKobo, o.oldestDays, o.payable])).toEqual([
      ["Top Feeds", 19_800_000, 0, 27, false],
      ["Vet Plus", 1_500_000, 0, 8, false],
      ["Amo Hatchery", 0, 85_000_000, null, false],
    ]);
    expect(a).toMatchObject({ used: 3, onList: 3 });
  });
});

describe("supplierList", () => {
  const month = periodRange("month", TODAY);
  const ask = (page = 1, size = 50) => ({ page, size });
  const names = (p: { rows: { name: string }[] }) => p.rows.map((r) => r.name);

  it("puts who's owed most first, then A to Z, a page at a time, with the whole list's sums", async () => {
    const { owner } = await farm();
    await createSupplier(owner, { name: "Bolt Fuel", supplies: ["fuel"] });
    const list = (page: number, filters = {}) =>
      supplierList(owner.businessId, { period: month, today: TODAY, money: true, filters, ask: ask(page, 2) });

    const first = await list(1);
    expect(names(first)).toEqual(["Top Feeds", "Vet Plus"]);
    expect(first).toMatchObject({ total: 4, page: 1, size: 2 });
    // Sums are every supplier's, not the page's.
    expect(first.sums).toEqual({ spentKobo: 116_200_000, purchases: 4, owedKobo: 21_300_000 });
    expect(names(await list(2))).toEqual(["Amo Hatchery", "Bolt Fuel"]);
    expect((await list(3)).rows).toEqual([]);

    // Narrowed in the query: the sums follow.
    const feed = await list(1, { supply: "feed" });
    expect(names(feed)).toEqual(["Top Feeds"]);
    expect(feed.sums).toEqual({ spentKobo: 29_700_000, purchases: 2, owedKobo: 19_800_000 });
  });

  it("sorts the whole list by name when asked, with no one put first, each page in that order", async () => {
    const { owner } = await farm();
    await createSupplier(owner, { name: "Bolt Fuel", supplies: ["fuel"] });
    const list = (page: number, money: boolean) =>
      supplierList(owner.businessId, {
        period: month,
        today: TODAY,
        money,
        filters: {},
        ask: ask(page, 3),
        sort: { sort: "name", dir: -1 },
      });
    expect(names(await list(1, true))).toEqual(["Vet Plus", "Top Feeds", "Bolt Fuel"]);
    expect(names(await list(2, true))).toEqual(["Amo Hatchery"]);
    expect(names(await list(1, false))).toEqual(["Vet Plus", "Top Feeds", "Bolt Fuel"]);
  });

  it("writes a supplier's CSV line, with the money only for those who see it", async () => {
    const { owner } = await farm();
    const [top] = (
      await supplierList(owner.businessId, { period: month, today: TODAY, money: true, filters: {}, ask: ask() })
    ).rows;
    expect(supplierCsvHeader(false)).toEqual(["Supplier", "Supplies", "Phone", "Paystack"]);
    expect(supplierCsvLine(top, false)).toHaveLength(4);
    expect(supplierCsvLine(top, true)).toEqual([
      top.name,
      "Feed",
      top.phone,
      top.bank?.payable ? "Can pay" : top.bank ? "Check account" : "No bank",
      top.spentKobo / 100,
      top.purchases,
      top.owedKobo / 100,
      top.lastPurchase ?? "",
    ]);
  });

  it("reads the filters an API is asked for, refusing one that can't be on its field", () => {
    const ask = (q: string) => askSupplierFilters(new URLSearchParams(q));
    expect(ask("")).toEqual({ q: "", supply: undefined, status: "active", show: undefined });
    expect(ask("q= amo &supply=feed&status=all&show=nobank")).toEqual({
      q: "amo",
      supply: "feed",
      status: "all",
      show: "nobank",
    });
    for (const [q, field] of [
      ["supply=gold", "supply"],
      ["status=gone", "status"],
      ["show=all", "show"],
    ])
      expect(() => ask(q)).toThrow(expect.objectContaining({ status: 400, field }));
  });

  it("filters by words, what they supply, status and what to show", async () => {
    const { owner, vet } = await farm();
    await createSupplier(owner, { name: "Bolt Fuel", supplies: ["fuel"], contactName: "Kunle" });
    await SupplierModel.updateOne({ _id: vet.id }, { $set: { archived: true } });
    const list = async (filters: Parameters<typeof supplierList>[1]["filters"]) =>
      names(await supplierList(owner.businessId, { period: month, today: TODAY, money: true, filters, ask: ask() }));

    expect(await list({})).toEqual(["Top Feeds", "Amo Hatchery", "Bolt Fuel"]);
    expect(await list({ status: "archived" })).toEqual(["Vet Plus"]);
    expect(await list({ status: "all" })).toEqual(["Top Feeds", "Vet Plus", "Amo Hatchery", "Bolt Fuel"]);
    expect(await list({ q: "amo" })).toEqual(["Amo Hatchery"]);
    expect(await list({ q: "kunle" })).toEqual(["Bolt Fuel"]);
    // What they supply, in words: "chicks" is Amo's.
    expect(await list({ q: "chicks" })).toEqual(["Amo Hatchery"]);
    expect(await list({ q: "(" })).toEqual([]);
    expect(await list({ show: "owed" })).toEqual(["Top Feeds", "Amo Hatchery"]);
    expect(await list({ show: "bought" })).toEqual(["Top Feeds", "Amo Hatchery"]);
    expect(await list({ show: "nobank" })).toEqual(["Top Feeds", "Amo Hatchery", "Bolt Fuel"]);
    expect(await list({ show: "owed", supply: "chicks" })).toEqual(["Amo Hatchery"]);
  });

  it("without money, lists A to Z with nothing spent or owed", async () => {
    const { owner } = await farm();
    const page = await supplierList(owner.businessId, {
      period: month,
      today: TODAY,
      money: false,
      filters: { show: "owed" },
      ask: ask(1, 2),
    });
    expect(names(page)).toEqual(["Amo Hatchery", "Top Feeds"]);
    expect(page.total).toBe(3);
    expect(page.rows.every((r) => r.spentKobo === 0 && r.owedKobo === 0 && r.lastPurchase === null)).toBe(true);
    expect(page.sums).toEqual({ spentKobo: 0, purchases: 0, owedKobo: 0 });
  });

  it("is empty for a business with none", async () => {
    const page = await supplierList(String(oid()), {
      period: month,
      today: TODAY,
      money: true,
      filters: {},
      ask: ask(),
    });
    expect(page).toMatchObject({ rows: [], total: 0, sums: { spentKobo: 0, purchases: 0, owedKobo: 0 } });
  });

  it("reads its filters from the address, leaving out what it doesn't know", () => {
    expect(readSupplierFilters({ q: " amo ", supply: "feed", status: "archived", show: "owed" })).toEqual({
      q: "amo",
      supply: "feed",
      status: "archived",
      show: "owed",
    });
    expect(readSupplierFilters({ supply: "gold", status: "gone", show: ["owed"] })).toEqual({
      q: "",
      supply: undefined,
      status: "active",
      show: undefined,
    });
    expect(readSupplierFilters({ status: "all" }).status).toBe("all");
  });

  it("opens the first page of 10,000 suppliers in under a second", async () => {
    const owner = actor({ email: "a@f.com" });
    await seatActors();
    const businessId = new Types.ObjectId(owner.businessId);
    await SupplierModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => ({
        businessId,
        name: `Supplier ${String(i).padStart(5, "0")}`,
        nameKey: `supplier ${i}`,
        supplies: ["feed"],
        contactName: "",
        phone: "",
        email: "",
        address: "",
        notes: "",
        bank: null,
        archived: false,
        deletedAt: null,
      })),
    );
    await SupplierModel.syncIndexes();
    const started = performance.now();
    const page = await supplierList(owner.businessId, {
      period: month,
      today: TODAY,
      money: true,
      filters: {},
      ask: ask(),
    });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, size: 50 });
    expect(page.rows[0].name).toBe("Supplier 00000");
    expect(page.rows).toHaveLength(50);
  }, 60_000);
});
