import { describe, expect, it } from "vitest";

import { dosesDue, saveFarmDay } from ".";
import { createBatch } from "@/lib/batches/service";
import { createHouse } from "@/lib/houses/service";
import { createItem } from "@/lib/inventory/items";
import { HealthEventModel } from "@/models/health-event";
import { StockMovementModel } from "@/models/stock-movement";
import { actor as signedIn, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

// Placed on 2 Nov: on the 26th the batches are 24 days old, Gumboro's first dose (day 14) overdue.
const TODAY = "2026-11-26";
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; message: string }) => ({ status: e.status, message: e.message }),
  );

async function farm(count: number) {
  const actor = signedIn({ name: "Tunde", email: "t@f.com", role: "staff" });
  await seatActors();
  const owner = { ...actor, role: "owner" as const };
  const batches = [];
  for (let i = 1; i <= count; i++) {
    const house = await createHouse(owner, { name: `House ${i}`, capacity: 5000 });
    const { batch } = await createBatch(
      owner,
      {
        houseId: house.id,
        placedOn: "2026-11-02",
        breed: "Arbor Acres",
        delivered: 1000,
        pricePerChickKobo: 85_000,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
      },
      {},
      TODAY,
    );
    batches.push(batch);
  }
  const gumboro = await createItem(owner, { name: "Gumboro vaccine", category: "vaccine", unit: "vial" });
  const amprolium = await createItem(owner, {
    name: "Amprolium",
    category: "medication",
    unit: "sachet",
    withdrawalDays: 7,
  });
  return { actor, batches, gumboro, amprolium };
}

describe("medicine and vaccines on the farm's day", () => {
  it("a vaccine given to B-05 and B-06 goes on both records as their dose, off stock once each", async () => {
    const { actor, batches, gumboro, amprolium } = await farm(6);
    const [, , , , b5, b6] = batches;
    const body = {
      date: TODAY,
      batches: [],
      medicine: [
        { itemId: gumboro.id, batchIds: [b5.id, b6.id], quantity: 1 },
        { itemId: amprolium.id, batchIds: [b6.id], quantity: 2 },
      ],
    };
    const { day } = await saveFarmDay(actor, body, { requestId: "day-medicine-01" }, TODAY);
    const events = await HealthEventModel.find({ farmId: actor.farmId }).sort({ batchId: 1, kind: 1 }).lean();
    expect(
      events.map((e) => ({ batch: String(e.batchId), kind: e.kind, key: e.scheduleKey, days: e.withdrawalDays })),
    ).toEqual([
      { batch: b5.id, kind: "vaccination", key: "ibd-1", days: 0 },
      { batch: b6.id, kind: "medication", key: null, days: 7 },
      { batch: b6.id, kind: "vaccination", key: "ibd-1", days: 0 },
    ]);
    expect(events.every((e) => String(e.farmDayId) === day.id && e.notes === "From the farm's day")).toBe(true);
    const used = await StockMovementModel.find({ farmId: actor.farmId, "source.kind": "health" }).lean();
    expect(used.map((m) => m.quantity).sort()).toEqual([-1, -1, -2]);

    // Sent again: nothing twice.
    await saveFarmDay(actor, body, { requestId: "day-medicine-01" }, TODAY);
    expect(await HealthEventModel.countDocuments({ farmId: actor.farmId })).toBe(3);

    // Opened again, only B-05 got the vaccine: B-06's records and stock come back.
    await saveFarmDay(
      actor,
      { ...body, medicine: [{ itemId: gumboro.id, batchIds: [b5.id], quantity: 1 }] },
      { version: day.version },
      TODAY,
    );
    const now = await HealthEventModel.find({ farmId: actor.farmId }).lean();
    expect(now.map((e) => String(e.batchId))).toEqual([b5.id]);
    expect(await StockMovementModel.countDocuments({ farmId: actor.farmId, "source.kind": "health" })).toBe(1);
  });

  it("a dose already on a batch's record isn't counted twice", async () => {
    const { actor, batches, gumboro } = await farm(1);
    const body = (date: string) => ({
      date,
      batches: [],
      medicine: [{ itemId: gumboro.id, batchIds: [batches[0].id], quantity: 1 }],
    });
    await saveFarmDay(actor, body("2026-11-25"), {}, TODAY);
    await saveFarmDay(actor, body(TODAY), {}, TODAY);
    const keys = (await HealthEventModel.find({ farmId: actor.farmId }).sort({ date: 1 }).lean()).map(
      (e) => e.scheduleKey,
    );
    // The 25th was Gumboro's first dose; on the 26th the booster (day 24) is the one due.
    expect(keys).toEqual(["ibd-1", "ibd-2"]);
  });

  it("refuses what isn't a medicine in the store, no batches, or no dose, and saves nothing", async () => {
    const { actor, batches, gumboro } = await farm(1);
    const feed = await createItem(
      { ...actor, role: "owner" },
      { name: "Starter", category: "feed", unit: "bag", unitKg: 25 },
    );
    const day = (medicine: unknown[]) => saveFarmDay(actor, { date: TODAY, batches: [], medicine }, {}, TODAY);
    expect(await refusal(day([{ itemId: feed.id, batchIds: [batches[0].id] }]))).toMatchObject({ status: 400 });
    expect(await refusal(day([{ itemId: gumboro.id, batchIds: [] }]))).toMatchObject({
      message: "Tick the batches that got Gumboro vaccine.",
    });
    expect(await refusal(day([{ itemId: gumboro.id, batchIds: [batches[0].id], quantity: 0 }]))).toMatchObject({
      message: "Say how much Gumboro vaccine each batch got.",
    });
    expect(await refusal(day([{ itemId: gumboro.id, batchIds: ["a".repeat(24)] }]))).toMatchObject({
      message: "A batch that got Gumboro vaccine has no birds that day.",
    });
    expect(await HealthEventModel.countDocuments({ farmId: actor.farmId })).toBe(0);
  });

  it("says which doses are due on a day, leaving out those given", async () => {
    const { actor, batches, gumboro } = await farm(2);
    const [a, b] = batches;
    await saveFarmDay(
      actor,
      { date: TODAY, batches: [], medicine: [{ itemId: gumboro.id, batchIds: [a.id] }] },
      {},
      TODAY,
    );
    const due = await dosesDue(actor.farmId, batches, TODAY);
    // Day 24: Newcastle's first (7) and second (21) and Gumboro's booster (24) for both; Gumboro's first only for B.
    expect(due.filter((d) => d.batchId === a.id).map((d) => d.key)).toEqual(["nd-1", "nd-2", "ibd-2"]);
    expect(due.filter((d) => d.batchId === b.id).map((d) => d.key)).toEqual(["nd-1", "ibd-1", "nd-2", "ibd-2"]);
    expect(await dosesDue(actor.farmId, [], TODAY)).toEqual([]);
  });
});
