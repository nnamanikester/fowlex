import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { batchOverhead, birdDays, monthBounds, monthOverhead, monthsBetween, splitByBirdDays } from "./overhead";
import { createAsset } from "@/lib/assets/service";
import { batchCosts } from "@/lib/batches/costs";
import { createBatch } from "@/lib/batches/service";
import { createExpense } from "@/lib/expenses/service";
import { createHouse } from "@/lib/houses/service";
import { createItem } from "@/lib/inventory/items";
import { createLog } from "@/lib/logs/service";
import { monthPnl } from "./pnl";
import { wholeBusiness } from "./scope";
import { BatchModel } from "@/models/batch";
import { ExpenseModel } from "@/models/expense";
import { InvoiceModel } from "@/models/invoice";
import { SalesOrderModel } from "@/models/sales-order";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-12-05";

async function farm() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  const place = async (placedOn: string, delivered: number) =>
    (
      await createBatch(
        owner,
        {
          houseId: house.id,
          placedOn,
          breed: "Ross 308",
          delivered,
          pricePerChickKobo: 0,
          targetSellAgeDays: 42,
          targetWeightGrams: 2200,
        },
        { confirm: true },
        TODAY,
      )
    ).batch;
  const spend = (over: Record<string, unknown>) =>
    createExpense(owner, { payeeName: "", method: "cash", ...over }, {}, TODAY);
  return { owner, place, spend };
}

describe("shared costs split by bird-days", () => {
  it("splits ₦400,000 of rent ₦300,000 and ₦100,000 between 30,000 and 10,000 bird-days", async () => {
    const { owner, place, spend } = await farm();
    // 1,000 birds all of November, and 1,000 from the 21st: 30,000 and 10,000 bird-days.
    const a = await place("2026-11-01", 1000);
    const b = await place("2026-11-21", 1000);
    await spend({ date: "2026-11-15", category: "rent", description: "House rent", amountKobo: 40_000_000 });
    // Charged to a batch, so not shared; and a month away, so not November's.
    await spend({
      date: "2026-11-15",
      category: "labour",
      description: "Catchers",
      amountKobo: 5_000_000,
      batchId: a.id,
    });
    await spend({ date: "2026-10-30", category: "rent", description: "October rent", amountKobo: 9_000_000 });

    const nov = await monthOverhead(owner, "2026-11", TODAY);
    expect(nov).toEqual({
      month: "2026-11",
      expensesKobo: 40_000_000,
      depreciationKobo: 0,
      totalKobo: 40_000_000,
      batches: [
        { batchId: a.id, code: a.code, birdDays: 30_000, shareKobo: 30_000_000 },
        { batchId: b.id, code: b.code, birdDays: 10_000, shareKobo: 10_000_000 },
      ],
      unsharedKobo: 0,
    });
    // October had no birds: its rent has no batch to go to.
    expect(await monthOverhead(owner, "2026-10", TODAY)).toMatchObject({
      totalKobo: 9_000_000,
      batches: [],
      unsharedKobo: 9_000_000,
    });
    // December so far: up to today, the 5th; nothing spent yet.
    expect(await monthOverhead(owner, "2026-12", TODAY)).toMatchObject({
      totalKobo: 0,
      batches: [
        { batchId: a.id, birdDays: 5000, shareKobo: 0 },
        { batchId: b.id, birdDays: 5000, shareKobo: 0 },
      ],
    });
    // The batch page counts its share in its costs.
    expect(await batchOverhead(owner, { id: a.id, placedOn: "2026-11-01", closedOn: null }, TODAY)).toEqual([
      { month: "2026-11", shareKobo: 30_000_000 },
      { month: "2026-12", shareKobo: 0 },
    ]);
    expect(await batchCosts(owner, a.id, TODAY)).toMatchObject({
      sharedKobo: 30_000_000,
      totalKobo: 35_000_000,
    });
  });

  it("counts deaths, culls, sales, deliveries, closing and equipment wear", async () => {
    const { owner, place, spend } = await farm();
    const a = await place("2026-11-01", 100);
    const b = await place("2026-11-01", 100);
    // A: 10 die on the 10th (90 from the 11th), a week's log takes 7 more over the 20th–26th.
    await createLog(owner, { batchId: a.id, date: "2026-11-10", deaths: 10 }, {}, TODAY);
    await createLog(owner, { batchId: a.id, date: "2026-11-20", endDate: "2026-11-26", culls: 7 }, {}, TODAY);
    // B: 40 delivered to a customer on the 16th, then closed on the 20th.
    await SalesOrderModel.collection.insertOne({
      businessId: new Types.ObjectId(owner.businessId),
      status: "delivered",
      deliveryDate: "2026-11-15",
      deliveredOn: "2026-11-16",
      lines: [
        { batchId: new Types.ObjectId(b.id), birds: 40 },
        { batchId: null, birds: 5 },
        { batchId: new Types.ObjectId(), birds: 3 },
      ],
    });
    await BatchModel.updateOne({ _id: b.id }, { $set: { status: "closed", closedOn: "2026-11-20" } });
    // A ₦120,000 generator over 12 months: ₦10,000 a month.
    await createAsset(
      owner,
      {
        name: "Generator",
        kind: "generator",
        costKobo: 12_000_000,
        salvageKobo: 0,
        purchasedOn: "2026-06-10",
        usefulLifeMonths: 12,
        notes: "",
      },
      TODAY,
    );
    await spend({ date: "2026-11-30", category: "utilities", description: "Power", amountKobo: 1_000 });
    // Feed bought for the store: the bags are a cost as they're used; only the ₦50 delivery is shared.
    const feed = await createItem(owner, { name: "Grower", category: "feed", unit: "bag", unitKg: 25 });
    await spend({
      date: "2026-11-30",
      category: "feed",
      description: "",
      lines: [{ itemId: feed.id, quantity: 10, unitCostKobo: 1_800_000 }],
      deliveryKobo: 5_000,
    });

    const nov = await monthOverhead(owner, "2026-11", TODAY);
    // A: 100×10 + 90×9 (11th–19th) + a cull a day from the 20th: 89, 88… 84 on the 26th's morning, then 83 to the 30th.
    const aDays = 1000 + 90 * 10 + (89 + 88 + 87 + 86 + 85 + 84) + 83 * 4;
    // B: 100×16 (1st–16th) + 60×4 (17th–20th).
    const bDays = 1600 + 240;
    expect(nov.batches.map((x) => x.birdDays)).toEqual([aDays, bDays]);
    expect(nov).toMatchObject({ expensesKobo: 6_000, depreciationKobo: 1_000_000, totalKobo: 1_006_000 });
    expect(nov.batches.reduce((n, x) => n + x.shareKobo, 0)).toBe(1_006_000);
    // A batch that lost every bird in October has no bird-days in November, so no share.
    const lost = await place("2026-10-01", 50);
    await createLog(owner, { batchId: lost.id, date: "2026-10-05", deaths: 50 }, {}, TODAY);
    expect((await monthOverhead(owner, "2026-11", TODAY)).batches.map((x) => x.batchId)).toEqual([a.id, b.id]);
    // Closed in November: nothing of December's.
    expect((await monthOverhead(owner, "2026-12", TODAY)).batches.map((x) => x.batchId)).toEqual([a.id]);
  });
});

describe("costs shared across a business's farms", () => {
  it("shares a ₦400,000 whole-business cost ₦300,000 and ₦100,000 between farms with 30,000 and 10,000 bird-days", async () => {
    const owner = actor({ email: "a@f.com" });
    const second = actor({ email: "b@f.com", farmId: String(new Types.ObjectId()), businessId: owner.businessId });
    await seatActors();
    const place = async (who: typeof owner, placedOn: string) => {
      const house = await createHouse(who, { name: "House 1", capacity: 5000 });
      return (
        await createBatch(
          who,
          {
            houseId: house.id,
            placedOn,
            breed: "Ross 308",
            delivered: 1000,
            pricePerChickKobo: 0,
            targetSellAgeDays: 42,
            targetWeightGrams: 2200,
          },
          { confirm: true },
          TODAY,
        )
      ).batch;
    };
    // 1,000 birds on the first farm all of November, 1,000 on the second from the 21st.
    const a = await place(owner, "2026-11-01");
    const b = await place(second, "2026-11-21");
    const businessId = new Types.ObjectId(owner.businessId);
    // Office rent for the whole business (no farm), and the second farm's own power.
    await ExpenseModel.create({
      businessId,
      farmId: null,
      number: "EXP-2026-9001",
      date: "2026-11-15",
      category: "rent",
      description: "Head office",
      amountKobo: 40_000_000,
      method: "cash",
      paymentStatus: "paid",
      paidOn: "2026-11-15",
    });
    await createExpense(
      second,
      {
        date: "2026-11-25",
        category: "utilities",
        description: "Power",
        amountKobo: 5_000_000,
        payeeName: "",
        method: "cash",
      },
      {},
      TODAY,
    );
    // One invoice for birds from both farms, delivered on the last day (so every bird-day stays).
    const customerId = new Types.ObjectId();
    const orderId = (
      await SalesOrderModel.collection.insertOne({
        businessId,
        customerId,
        number: "SO-1",
        status: "invoiced",
        deliveryDate: "2026-11-30",
        deliveredOn: "2026-11-30",
        lines: [
          { batchId: new Types.ObjectId(a.id), birds: 100, priceKobo: 700_000, pricing: "perBird", weightGrams: 0 },
          { batchId: new Types.ObjectId(b.id), birds: 50, priceKobo: 700_000, pricing: "perBird", weightGrams: 0 },
        ],
        deliveryKobo: 0,
        deletedAt: null,
      })
    ).insertedId;
    await InvoiceModel.collection.insertOne({
      businessId,
      customerId,
      number: "INV-1",
      state: "sent",
      issueDate: "2026-11-30",
      dueDate: "2026-12-14",
      orderIds: [orderId],
      subtotalKobo: 105_000_000,
      discountKobo: 0,
      vatKobo: 0,
      totalKobo: 105_000_000,
      paidKobo: 0,
      deletedAt: null,
    });

    const business = await monthOverhead(wholeBusiness(owner.businessId), "2026-11", TODAY);
    expect(business).toEqual({
      month: "2026-11",
      expensesKobo: 45_000_000,
      depreciationKobo: 0,
      totalKobo: 45_000_000,
      batches: [
        { batchId: a.id, code: a.code, birdDays: 30_000, shareKobo: 30_000_000 },
        // Its ₦100,000 of the office, and all its own farm's power.
        { batchId: b.id, code: b.code, birdDays: 10_000, shareKobo: 15_000_000 },
      ],
      unsharedKobo: 0,
    });
    // Each farm: its own costs and its batches' part of the business's.
    expect(await monthOverhead(owner, "2026-11", TODAY)).toEqual({
      month: "2026-11",
      expensesKobo: 30_000_000,
      depreciationKobo: 0,
      totalKobo: 30_000_000,
      batches: [{ batchId: a.id, code: a.code, birdDays: 30_000, shareKobo: 30_000_000 }],
      unsharedKobo: 0,
    });
    expect(await monthOverhead(second, "2026-11", TODAY)).toMatchObject({
      expensesKobo: 15_000_000,
      totalKobo: 15_000_000,
      batches: [{ batchId: b.id, shareKobo: 15_000_000 }],
    });

    // Each farm's profit adds up to the business's.
    const [first, other, whole] = await Promise.all([
      monthPnl(owner, "2026-11", "accrual", TODAY),
      monthPnl(second, "2026-11", "accrual", TODAY),
      monthPnl(wholeBusiness(owner.businessId), "2026-11", "accrual", TODAY),
    ]);
    expect(first).toMatchObject({ incomeKobo: 70_000_000, sharedKobo: 30_000_000, profitKobo: 40_000_000 });
    expect(other).toMatchObject({ incomeKobo: 35_000_000, sharedKobo: 15_000_000, profitKobo: 20_000_000 });
    expect(whole).toMatchObject({ incomeKobo: 105_000_000, sharedKobo: 45_000_000, profitKobo: 60_000_000 });
    expect(first.profitKobo + other.profitKobo).toBe(whole.profitKobo);
    expect(first.costKobo + other.costKobo).toBe(whole.costKobo);
    // The batch page counts the same share.
    expect(await batchOverhead(second, { id: b.id, placedOn: "2026-11-21", closedOn: null }, TODAY)).toEqual([
      { month: "2026-11", shareKobo: 15_000_000 },
      { month: "2026-12", shareKobo: 0 },
    ]);
  });

  it("keeps a whole-business cost with no birds anywhere in the business's month, and out of each farm's", async () => {
    const owner = actor({ email: "a@f.com" });
    await seatActors();
    await ExpenseModel.create({
      businessId: owner.businessId,
      farmId: null,
      number: "EXP-2026-9002",
      date: "2026-10-15",
      category: "rent",
      amountKobo: 9_000_000,
      method: "cash",
      paymentStatus: "unpaid",
    });
    expect(await monthOverhead(wholeBusiness(owner.businessId), "2026-10", TODAY)).toMatchObject({
      expensesKobo: 9_000_000,
      totalKobo: 9_000_000,
      batches: [],
      unsharedKobo: 9_000_000,
    });
    expect(await monthOverhead(owner, "2026-10", TODAY)).toMatchObject({ totalKobo: 0, unsharedKobo: 0 });
  });
});

describe("the arithmetic", () => {
  it("counts the birds alive each morning, within the batch's days", () => {
    const batch = { placedOn: "2026-11-03", closedOn: "2026-11-06", placed: 10 };
    expect(birdDays(batch, [{ date: "2026-11-04", birds: 4 }], "2026-11-01", "2026-11-30")).toBe(10 + 10 + 6 + 6);
    expect(birdDays(batch, [{ date: "2026-11-01", birds: 20 }], "2026-11-01", "2026-11-30")).toBe(0);
    expect(birdDays(batch, [], "2026-12-01", "2026-12-31")).toBe(0);
  });

  it("shares whole kobo that add up to the total", () => {
    expect([
      ...splitByBirdDays(
        100,
        new Map([
          ["a", 1],
          ["b", 1],
          ["c", 1],
        ]),
      ),
    ]).toEqual([
      ["a", 34],
      ["b", 33],
      ["c", 33],
    ]);
    expect([
      ...splitByBirdDays(
        40_000_000,
        new Map([
          ["a", 30_000],
          ["b", 10_000],
        ]),
      ),
    ]).toEqual([
      ["a", 30_000_000],
      ["b", 10_000_000],
    ]);
    expect([...splitByBirdDays(0, new Map([["a", 1]]))]).toEqual([["a", 0]]);
    expect([...splitByBirdDays(5, new Map())]).toEqual([]);
  });

  it("walks months", () => {
    expect(monthBounds("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(monthsBetween("2026-11-20", "2027-02-01")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });
});
