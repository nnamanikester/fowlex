import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { wholeBusiness } from "@/lib/finance/scope";
import { plannerBaseline, TYPICAL } from "./baseline";
import { deleteScenario, listScenarios, MAX_SCENARIOS, saveScenario } from "./scenarios";
import { closeBatch, createBatch } from "@/lib/batches/service";
import { createExpense } from "@/lib/expenses/service";
import { createHouse } from "@/lib/houses/service";
import { createItem } from "@/lib/inventory/items";
import { recordMovement } from "@/lib/inventory/movements";
import { createLog } from "@/lib/logs/service";
import { BatchModel } from "@/models/batch";
import { ContractModel } from "@/models/contract";
import { ScenarioModel } from "@/models/scenario";
import { SettingsModel } from "@/models/settings";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { sellBirds } from "@/test/sales";

setupTestDb();

const TODAY = "2026-11-28";

/** An owner on a farm of their own, seated. */
async function owner() {
  const a = actor({ email: "a@f.com" });
  await seatActors();
  return a;
}

describe("plannerBaseline", () => {
  it("starts from a typical farm when nothing is recorded", async () => {
    const b = await plannerBaseline(wholeBusiness((await owner()).businessId), TODAY);
    expect(b.input).toEqual(TYPICAL);
    expect(Object.values(b.sources).every((s) => s === "typical")).toBe(true);
  });

  it("starts from the farm's own batches, feed, prices and shared costs", async () => {
    const a = await owner();
    const house = await createHouse(a, { name: "House 1", capacity: 5000 });
    const place = async (placedOn: string, delivered: number, pricePerChickKobo: number) =>
      (
        await createBatch(
          a,
          {
            houseId: house.id,
            placedOn,
            breed: "Ross 308",
            delivered,
            pricePerChickKobo,
            targetSellAgeDays: 42,
            targetWeightGrams: 2000,
          },
          { confirm: true },
          TODAY,
        )
      ).batch;
    // One closed batch: 1,000 placed, 60 lost and 940 sold, ₦240,000 of drugs and labour.
    const old = await place("2026-07-01", 1000, 80_000);
    await createLog(a, { batchId: old.id, date: "2026-07-20", deaths: 50, culls: 10 }, {}, TODAY);
    await sellBirds(a.farmId, old.id, 940, "2026-08-12");
    const spend = (date: string, category: string, amountKobo: number, batchId?: string) =>
      createExpense(
        a,
        { date, category, description: category, amountKobo, payeeName: "", method: "cash", batchId },
        {},
        TODAY,
      );
    await spend("2026-07-10", "medication", 9_000_000, old.id);
    await spend("2026-08-12", "labour", 15_000_000, old.id);
    const version = (await BatchModel.findById(old.id).lean())!.__v;
    await closeBatch(a, old.id, { version, closedOn: "2026-08-15" }, TODAY);
    await place("2026-10-01", 2000, 90_000);
    await place("2026-11-01", 1500, 100_000);
    const feed = await createItem(a, { name: "Starter", category: "feed", unit: "bag", unitKg: 25 });
    await recordMovement(
      a,
      { itemId: feed.id, type: "opening", paidBy: "cash", quantity: 10, unitCostKobo: 2_000_000, date: "2026-11-01" },
      TODAY,
    );
    await spend("2026-10-05", "rent", 31_000_000); // ₦10,000 a day in October.

    const b = await plannerBaseline(wholeBusiness(a.businessId), TODAY);
    // The last three batches: 1,500 on average, at ₦900 a chick.
    expect(b.input).toMatchObject({ chicksPerBatch: 1500, chickKobo: 90_000, weightGrams: 2000 });
    expect(b.input.feedBagKobo).toBe(2_000_000);
    // Three batches in six months: one every two months.
    expect(b.input.batchesPerMonth).toBe(0.5);
    expect(b.input.sharedKoboPerMonth).toBe(30_000_000);
    // The closed batch: 6% lost, and ₦240,000 of drugs and labour over 1,000 chicks.
    expect(b.input).toMatchObject({ deathPct: 6, otherKoboPerChick: 24_000 });
    expect(b.sources).toMatchObject({ chicksPerBatch: "farm", feedBagKobo: "farm", priceKoboPerKg: "typical" });
  });
});

describe("plannerBaseline prices", () => {
  it("takes a per-kg price as it is, turns a per-bird one into a kg at the target weight, and counts a closed batch with no logs as no deaths", async () => {
    const a = await owner();
    const businessId = new Types.ObjectId(a.businessId);
    const house = await createHouse(a, { name: "House 1", capacity: 5000 });
    const { batch } = await createBatch(
      a,
      {
        houseId: house.id,
        placedOn: "2026-07-01",
        breed: "Ross 308",
        delivered: 1000,
        pricePerChickKobo: 80_000,
        targetSellAgeDays: 42,
        targetWeightGrams: 2500,
      },
      { confirm: true },
      TODAY,
    );
    await BatchModel.collection.updateOne({ _id: new Types.ObjectId(batch.id) }, { $set: { status: "closed" } });
    // A price list a bird: ₦7,500 at 2.5 kg is ₦3,000 a kg.
    await SettingsModel.collection.updateOne(
      { businessId },
      { $set: { prices: [{ _id: new Types.ObjectId(), name: "Live bird", pricing: "perBird", priceKobo: 750_000 }] } },
      { upsert: true },
    );
    let b = await plannerBaseline(wholeBusiness(a.businessId), TODAY);
    expect(b.input).toMatchObject({ priceKoboPerKg: 300_000, deathPct: 0 });
    // A running contract a kg wins.
    await ContractModel.collection.insertOne({
      businessId,
      customerId: new Types.ObjectId(),
      number: "CON-1",
      pricing: "perKg",
      priceKobo: 320_000,
      status: "active",
      startDate: "2026-01-01",
      endDate: "2027-01-01",
      deletedAt: null,
    });
    b = await plannerBaseline(wholeBusiness(a.businessId), TODAY);
    expect(b.input.priceKoboPerKg).toBe(320_000);
    expect(b.sources.priceKoboPerKg).toBe("farm");
  });
});

describe("scenarios", () => {
  const input = { ...TYPICAL, feedBagKobo: 1_980_000 };

  it("keeps plans by name, replaces one saved again, and deletes", async () => {
    const a = await owner();
    const kept = await saveScenario(a, { name: "  Feed up   10% ", input });
    expect(kept).toMatchObject({ name: "Feed up 10%", input });
    // The same name (any case) updates it.
    await saveScenario(a, { name: "feed UP 10%", input: { ...input, deathPct: 8 } });
    const list = await listScenarios(a.businessId);
    expect(list).toMatchObject({ total: 1, page: 1, size: MAX_SCENARIOS });
    expect(list.rows[0].input.deathPct).toBe(8);
    // Another business's plans are its own.
    expect((await listScenarios((await owner()).businessId)).rows).toEqual([]);
    await deleteScenario(a, kept.id);
    expect(await listScenarios(a.businessId)).toEqual({ rows: [], total: 0, page: 1, size: MAX_SCENARIOS });
    await expect(deleteScenario(a, kept.id)).rejects.toMatchObject({ status: 404 });
    await expect(deleteScenario(a, "nope")).rejects.toMatchObject({ status: 404 });
  });

  it("refuses a plan with no name, numbers out of range, or one too many", async () => {
    const a = await owner();
    await expect(saveScenario(a, { name: " ", input })).rejects.toMatchObject({ status: 400, field: "name" });
    await expect(saveScenario(a, { name: "x".repeat(61), input })).rejects.toMatchObject({ field: "name" });
    await expect(saveScenario(a, { name: "Bad", input: { ...input, deathPct: 120 } })).rejects.toMatchObject({
      field: "deathPct",
    });
    await expect(saveScenario(a, { name: "Bad", input: { ...input, fcr: "1.7" } })).rejects.toMatchObject({
      field: "fcr",
    });
    await expect(saveScenario(a, { name: "Bad" })).rejects.toMatchObject({ field: "chicksPerBatch" });
    // A farm's own numbers always keep, however big.
    await saveScenario(a, { name: "Big farm", input: { ...input, sharedKoboPerMonth: 107_208_070_404 } });
    for (let i = 1; i < MAX_SCENARIOS; i++) await saveScenario(a, { name: `Plan ${i}`, input });
    await expect(saveScenario(a, { name: "One more", input })).rejects.toMatchObject({ status: 409 });
  });

  it("lists newest first, a page at a time with the total", async () => {
    const a = await owner();
    for (const name of ["First", "Second", "Third"]) await saveScenario(a, { name, input });
    const first = await listScenarios(a.businessId, { page: 1, size: 2 });
    expect(first).toMatchObject({ total: 3, page: 1, size: 2 });
    expect(first.rows.map((s) => s.name)).toEqual(["Third", "Second"]);
    expect((await listScenarios(a.businessId, { page: 2, size: 2 })).rows.map((s) => s.name)).toEqual(["First"]);
  });

  it("opens the first page of 10,000 with the total in under a second", async () => {
    const a = await owner();
    const base = Date.now() - 10_000 * 60_000;
    await ScenarioModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => ({
        businessId: new Types.ObjectId(a.businessId),
        name: `Plan ${i}`,
        input,
        deletedAt: null,
        createdBy: null,
        createdAt: new Date(base + i * 60_000),
        updatedAt: new Date(base + i * 60_000),
      })),
    );
    await ScenarioModel.syncIndexes();
    const started = performance.now();
    const page = await listScenarios(a.businessId);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, page: 1, size: MAX_SCENARIOS });
    expect(page.rows[0].name).toBe("Plan 9999");
  }, 60_000);
});
