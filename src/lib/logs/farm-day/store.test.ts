import { describe, expect, it } from "vitest";

import { saveFarmDay } from ".";
import { createBatch } from "@/lib/batches/service";
import { createHouse } from "@/lib/houses/service";
import { createItem } from "@/lib/inventory/items";
import { recordMovement, stockLevels } from "@/lib/inventory/movements";
import { StockMovementModel } from "@/models/stock-movement";
import { actor as signedIn, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-26";
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; message: string }) => ({ status: e.status, message: e.message }),
  );

/** A farm with an old batch (day 35) and a young one (day 5), and 10 bags of starter. */
async function farm() {
  const actor = signedIn({ name: "Tunde", email: "t@f.com", role: "staff" });
  await seatActors();
  const owner = { ...actor, role: "owner" as const };
  const batches = [];
  for (const [i, placedOn] of [
    [1, "2026-10-22"],
    [2, "2026-11-21"],
  ] as const) {
    const house = await createHouse(owner, { name: `House ${i}`, capacity: 5000 });
    const { batch } = await createBatch(
      owner,
      {
        houseId: house.id,
        placedOn,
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
  const starter = await createItem(owner, { name: "Starter feed", category: "feed", unit: "bag", unitKg: 25 });
  await recordMovement(
    owner,
    { itemId: starter.id, type: "opening", paidBy: "cash", quantity: 10, unitCostKobo: 1_500_000, date: "2026-11-01" },
    TODAY,
  );
  const vaccine = await createItem(owner, { name: "Lasota", category: "vaccine", unit: "vial" });
  return { actor, batches, starter, vaccine };
}

const onHand = async (farmId: string, itemId: string) => (await stockLevels(farmId)).get(itemId)?.onHand ?? 0;

describe("what finished in the store, on the farm's day", () => {
  it("two bags of starter come off stock once, shared across the batches by what they eat", async () => {
    const { actor, batches, starter } = await farm();
    const body = { date: TODAY, batches: [], medicine: [], finished: [{ itemId: starter.id, quantity: 2 }] };
    const { day } = await saveFarmDay(actor, body, { requestId: "day-store-0001" }, TODAY);
    expect(await onHand(actor.farmId, starter.id)).toBe(8);
    const shares = await StockMovementModel.find({ farmId: actor.farmId, "source.kind": "farm-day" }).lean();
    const of = (id: string) => -(shares.find((m) => String(m.batchId) === id)?.quantity ?? 0);
    // The day-35 birds eat far more than the day-5 chicks; together exactly 2 bags.
    expect(of(batches[0].id)).toBeGreaterThan(of(batches[1].id) * 3);
    expect(of(batches[0].id) + of(batches[1].id)).toBeCloseTo(2, 6);
    expect(shares.every((m) => m.sharedFrom === TODAY && m.type === "usage")).toBe(true);

    // Sent again: once.
    await saveFarmDay(actor, body, { requestId: "day-store-0001" }, TODAY);
    expect(await onHand(actor.farmId, starter.id)).toBe(8);
    // Opened again, it was 3 bags: taken afresh, not on top.
    await saveFarmDay(
      actor,
      { ...body, finished: [{ itemId: starter.id, quantity: 3 }] },
      { version: day.version },
      TODAY,
    );
    expect(await onHand(actor.farmId, starter.id)).toBe(7);
  });

  it("with no batch with birds, it's the store's own use", async () => {
    const { actor, starter } = await farm();
    await saveFarmDay(
      actor,
      { date: "2026-10-01", batches: [], finished: [{ itemId: starter.id, quantity: 1 }] },
      {},
      TODAY,
    );
    const [line] = await StockMovementModel.find({ farmId: actor.farmId, "source.kind": "farm-day" }).lean();
    expect(line).toMatchObject({ quantity: -1, batchId: null, sharedFrom: null });
  });

  it("refuses what the store doesn't count, and nothing finished", async () => {
    const { actor, starter, vaccine } = await farm();
    const day = (finished: unknown[]) => saveFarmDay(actor, { date: TODAY, batches: [], finished }, {}, TODAY);
    expect(await refusal(day([{ itemId: vaccine.id, quantity: 1 }]))).toMatchObject({
      message: "Choose what finished from the store: feed, shavings, charcoal and the like.",
    });
    expect(await refusal(day([{ itemId: starter.id, quantity: 0 }]))).toMatchObject({
      message: "Say how much Starter feed finished.",
    });
    expect(await onHand(actor.farmId, starter.id)).toBe(10);
  });
});
