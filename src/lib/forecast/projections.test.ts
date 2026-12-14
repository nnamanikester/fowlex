import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { batchProjection, batchProjections, feedKoboPerKg, projectionPrice, sharedKoboPerDay } from "./projections";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { createExpense } from "@/lib/expenses/service";
import { batchesPnl } from "@/lib/finance/pnl";
import { createHouse } from "@/lib/houses/service";
import { createItem } from "@/lib/inventory/items";
import { recordMovement } from "@/lib/inventory/movements";
import { createLog } from "@/lib/logs/service";
import { ContractModel } from "@/models/contract";
import { SalesOrderModel } from "@/models/sales-order";
import { SettingsModel } from "@/models/settings";
import { actor, seatActors } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-28";

/** An owner on a farm of their own, seated. */
async function owner() {
  const a = actor({ email: "a@f.com" });
  await seatActors();
  return a;
}

async function place(actor: CurrentUser, delivered: number, placedOn = "2026-11-01") {
  const house = await createHouse(actor, { name: `House ${Math.random()}`, capacity: 10_000 });
  return (
    await createBatch(
      actor,
      {
        houseId: house.id,
        placedOn,
        breed: "Ross 308",
        delivered,
        pricePerChickKobo: 85_000,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
      },
      { confirm: true },
      TODAY,
    )
  ).batch;
}

const spend = (actor: CurrentUser, date: string, amountKobo: number) =>
  createExpense(
    actor,
    { date, category: "rent", description: "Rent", amountKobo, payeeName: "", method: "cash" },
    {},
    TODAY,
  );

describe("feedKoboPerKg", () => {
  it("prices a kg from feed bought in the last 90 days, else from any bought", async () => {
    const a = await owner();
    const feed = await createItem(a, { name: "Starter", category: "feed", unit: "bag", unitKg: 25 });
    const buy = (date: string, quantity: number, unitCostKobo: number) =>
      recordMovement(a, { itemId: feed.id, type: "opening", paidBy: "cash", quantity, unitCostKobo, date }, TODAY);
    await buy("2026-05-01", 10, 2_500_000);
    expect(await feedKoboPerKg(a, TODAY)).toBe(100_000); // ₦25,000 a 25 kg bag: ₦1,000 a kg.
    // 50 bags at ₦18,000 lately: the old price no longer counts.
    await buy("2026-10-31", 50, 1_800_000);
    expect(await feedKoboPerKg(a, TODAY)).toBe(72_000);
    // Drugs aren't feed.
    const b = await owner();
    const drug = await createItem(b, { name: "Amprolium", category: "medication", unit: "bottle" });
    await recordMovement(
      b,
      { itemId: drug.id, type: "opening", paidBy: "cash", quantity: 5, unitCostKobo: 500_000, date: "2026-11-01" },
      TODAY,
    );
    expect(await feedKoboPerKg(b, TODAY)).toBeNull();
  });
});

describe("projectionPrice", () => {
  it("takes a running contract, then the last 30 days' sales, then the price list", async () => {
    const a = await owner();
    const businessId = new Types.ObjectId(a.businessId);
    expect(await projectionPrice(a.businessId, TODAY)).toBeNull();
    await SettingsModel.collection.insertOne({
      businessId,
      prices: [{ _id: new Types.ObjectId(), name: "Live bird", pricing: "perBird", priceKobo: 700_000 }],
    });
    expect(await projectionPrice(a.businessId, TODAY)).toEqual({
      pricing: "perBird",
      priceKobo: 700_000,
      source: "list",
    });

    const order = (deliveryDate: string, status: string, priceKobo: number) =>
      SalesOrderModel.collection.insertOne({
        businessId,
        customerId: new Types.ObjectId(),
        number: `SO-${Math.random()}`,
        status,
        deliveryDate,
        lines: [{ batchId: new Types.ObjectId(), birds: 100, weightGrams: 200_000, pricing: "perKg", priceKobo }],
        deletedAt: null,
      });
    // Too long ago, or not delivered yet: not what birds are selling for now.
    await order("2026-10-01", "delivered", 250_000);
    await order("2026-11-20", "pending", 250_000);
    expect((await projectionPrice(a.businessId, TODAY))!.source).toBe("list");
    await order("2026-11-20", "delivered", 310_000);
    await order("2026-11-25", "invoiced", 330_000);
    expect(await projectionPrice(a.businessId, TODAY)).toEqual({
      pricing: "perKg",
      priceKobo: 320_000,
      source: "recent",
    });

    const contract = (status: string, endDate: string) =>
      ContractModel.collection.insertOne({
        businessId,
        customerId: new Types.ObjectId(),
        number: `CON-${Math.random()}`,
        pricing: "perKg",
        priceKobo: 300_000,
        status,
        startDate: "2026-06-01",
        endDate,
        deletedAt: null,
      });
    await contract("active", "2026-11-01"); // Ended.
    await contract("draft", "2027-06-01");
    expect((await projectionPrice(a.businessId, TODAY))!.source).toBe("recent");
    await contract("active", "2027-06-01");
    expect(await projectionPrice(a.businessId, TODAY)).toEqual({
      pricing: "perKg",
      priceKobo: 300_000,
      source: "contract",
    });
  });
});

describe("sharedKoboPerDay", () => {
  it("is last month's shared costs a day, or this month's so far", async () => {
    const a = await owner();
    expect(await sharedKoboPerDay(a, TODAY)).toBe(0);
    // ₦280,000 rent in 28 days of November so far.
    await spend(a, "2026-11-05", 28_000_000);
    expect(await sharedKoboPerDay(a, TODAY)).toBe(1_000_000);
    // ₦620,000 in October's 31 days.
    await spend(a, "2026-10-05", 62_000_000);
    expect(await sharedKoboPerDay(a, TODAY)).toBe(2_000_000);
  });
});

describe("batchProjections", () => {
  it("projects each growing batch to its sale, sharing the farm's costs by its birds", async () => {
    const a = await owner();
    expect(await batchProjections(a, TODAY)).toMatchObject({ batches: [], price: null, feedKoboPerKg: null });

    const big = await place(a, 3000, "2026-11-01");
    const small = await place(a, 1000, "2026-10-25");
    await place(a, 500, "2026-12-10"); // Booked ahead: not on the farm yet.
    await spend(a, "2026-10-05", 62_000_000); // ₦20,000 a day.
    const feed = await createItem(a, { name: "Starter", category: "feed", unit: "bag", unitKg: 25 });
    await recordMovement(
      a,
      { itemId: feed.id, type: "opening", paidBy: "cash", quantity: 50, unitCostKobo: 1_800_000, date: "2026-10-31" },
      TODAY,
    );
    await createLog(a, { batchId: small.id, date: "2026-11-20", deaths: 10, avgWeightGrams: 1200 }, {}, TODAY);

    const p = await batchProjections(a, TODAY);
    expect(p).toMatchObject({ feedKoboPerKg: 72_000, sharedKoboPerDay: 2_000_000, price: null });
    // The sooner sale first: placed 25 Oct, it sells on 6 Dec.
    expect(p.batches.map((b) => b.code)).toEqual([small.code, big.code]);
    const [s, b] = p.batches;
    expect(s).toMatchObject({ saleOn: "2026-12-06", daysLeft: 8, liveBirds: 990, ageDays: 34 });
    expect(b).toMatchObject({ saleOn: "2026-12-13", daysLeft: 15, liveBirds: 3000, missing: ["selling price"] });
    // ₦20,000 a day shared over 3,990 birds: the big batch carries 3,000 of them.
    expect(b.sharedKobo).toBe(Math.round(((2_000_000 * 3000) / 3990) * 15));
    expect(s.sharedKobo).toBe(Math.round(((2_000_000 * 990) / 3990) * 8));
    // Weighed at day 26 at 1.2 kg, 10% ahead of its curve (1,089 g), it's projected heavier than its 2.2 kg target.
    expect(s.growthRatio).toBeGreaterThan(1);
    expect(s.weightAtSaleGrams).toBeGreaterThan(2200);
    // Costs so far are its profit and loss's, so the forecast and the reports agree.
    const pnl = (await batchesPnl(a, "accrual", TODAY)).find((r) => r.batchId === big.id)!;
    expect(b.costKobo).toBe(pnl.costKobo + b.feedKobo + b.sharedKobo);

    expect(await batchProjection(a, small.id, TODAY)).toMatchObject({ code: small.code });
    expect(await batchProjection(a, "nope", TODAY)).toBeNull();
    expect(await batchProjection(a, String(oid()), TODAY)).toBeNull();
  });
});
