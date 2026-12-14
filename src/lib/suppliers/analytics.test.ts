import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { supplierAnalytics } from "./analytics";
import { createSupplier } from "./service";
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

    const row = (id: string) => a.rows.find((r) => r.id === id)!;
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
    expect(r.rows.find((x) => x.id === idle.id)).toMatchObject({ purchases: 0, lastPurchase: null, oldestDays: null });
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
    expect(quiet).toMatchObject({ rows: [], spentKobo: 0, owedKobo: 0, series: [], prices: [], payouts: [] });
  });
});
