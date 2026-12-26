import { describe, expect, it } from "vitest";

import { discardCount, submitCount } from "./counts";
import { createItem, setLogDaily } from "./items";
import { listMovements, recordMovement, stockLevels } from "./movements";
import { batchCosts } from "@/lib/batches/costs";
import { createBatch } from "@/lib/batches/service";
import { createHouse } from "@/lib/houses/service";
import { createLog } from "@/lib/logs/service";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { StockMovementModel } from "@/models/stock-movement";

setupTestDb();

const TODAY = "2026-11-26";
const add = (n: number, m: number) => Math.round((n + m) * 1000) / 1000;

/**
 * Two houses: B-young placed 20 Nov (its first week) and B-old placed 22 Oct (its fifth), 1,000
 * birds each, and the store stocked on 19 Nov: 20 bags of feed, 6 of charcoal, 10 of shavings.
 */
async function farm() {
  const owner = actor({ email: "a@f.com" });
  const staff = actor({ farmId: owner.farmId, name: "Tunde", email: "a@f.com", role: "staff" });
  await seatActors();
  const place = async (name: string, placedOn: string) => {
    const house = await createHouse(owner, { name, capacity: 5000 });
    const { batch } = await createBatch(
      owner,
      {
        houseId: house.id,
        placedOn,
        breed: "Ross 308",
        delivered: 1000,
        pricePerChickKobo: 85_000,
        targetSellAgeDays: 49,
        targetWeightGrams: 2200,
      },
      {},
      placedOn,
    );
    return batch;
  };
  const old = await place("House 1", "2026-10-22");
  const young = await place("House 2", "2026-11-20");
  const stocked = async (name: string, category: string, quantity: number) => {
    const item = await createItem(owner, { name, category, unit: "bag", ...(category === "feed" && { unitKg: 25 }) });
    await recordMovement(
      owner,
      { itemId: item.id, type: "opening", paidBy: "cash", quantity, unitCostKobo: 2_000_000, date: "2026-11-19" },
      TODAY,
    );
    return item;
  };
  const feed = await stocked("Starter feed", "feed", 20);
  const charcoal = await stocked("Charcoal", "fuel", 6);
  const shavings = await stocked("Wood shavings", "litter", 10);
  const onHand = async (id: string) => (await stockLevels(owner.farmId)).get(id)?.onHand;
  const shares = async (itemId: string) =>
    Object.fromEntries(
      (await listMovements(owner.farmId, itemId))
        .filter((m) => m.source?.kind === "count" && m.batchId)
        .map((m) => [m.batchId === old.id ? "old" : "young", -m.quantity]),
    );
  return { owner, staff, old, young, feed, charcoal, shavings, onHand, shares };
}

describe("sharing what a count found used", () => {
  it("shares 10 bags of feed used in a week by intake: the week-5 batch takes most, exactly 10 in all", async () => {
    const { owner, staff, old, young, feed, onHand, shares } = await farm();
    const count = await submitCount(staff, { lines: [{ itemId: feed.id, counted: 10 }] }, TODAY);
    expect(count.status).toBe("applied");
    expect(await onHand(feed.id)).toBe(10);
    const split = await shares(feed.id);
    expect(split.old).toBeGreaterThan(8);
    expect(split.young).toBeGreaterThan(0);
    expect(add(split.old, split.young)).toBe(10);
    // Each share is a usage line on its batch at the store's cost: ₦20,000 a bag.
    const costs = await batchCosts(owner, old.id, TODAY);
    expect(costs.stock).toMatchObject([{ itemId: feed.id, quantity: split.old }]);
    expect(costs.stock[0].costKobo).toBe(Math.round(split.old * 2_000_000));
    expect(costs.byKind.feed).toBe(costs.stock[0].costKobo);
    expect((await batchCosts(owner, young.id, TODAY)).stock[0].quantity).toBe(split.young);

    // Thrown away: the shares go back, and the feed with them.
    await discardCount(owner, count.id, { version: count.version });
    expect(await shares(feed.id)).toEqual({});
    expect(await onHand(feed.id)).toBe(20);
    expect((await batchCosts(owner, old.id, TODAY)).stock).toEqual([]);
  });

  it("gives charcoal only to the brooding batch, and shavings by bird-days", async () => {
    const { staff, charcoal, shavings, shares } = await farm();
    await submitCount(
      staff,
      {
        lines: [
          { itemId: charcoal.id, counted: 2 },
          { itemId: shavings.id, counted: 7 },
        ],
      },
      TODAY,
    );
    expect(await shares(charcoal.id)).toEqual({ young: 4 });
    const litter = await shares(shavings.id);
    // B-old had birds all 7 days; B-young was placed on the first of them: the same bird-days.
    expect(litter).toEqual({ old: 1.5, young: 1.5 });
  });

  it("shares only over the days since the last count, by the birds alive then", async () => {
    const { owner, staff, old, young, shavings, shares } = await farm();
    // Counted on 23 Nov: the 4 days since 19 Nov.
    await submitCount(staff, { date: "2026-11-23", lines: [{ itemId: shavings.id, counted: 8 }] }, TODAY);
    // Then B-old lost half its birds on 24 Nov: from then, B-young has twice its bird-days.
    await createLog(owner, { batchId: old.id, date: "2026-11-24", deaths: 500 }, {}, TODAY);
    await submitCount(staff, { lines: [{ itemId: shavings.id, counted: 6.5 }] }, TODAY);
    const all = await listMovements(owner.farmId, shavings.id);
    const second = all.filter((m) => m.source?.kind === "count" && m.date === TODAY);
    const of = (id: string) => -second.find((m) => m.batchId === id)!.quantity;
    // Each share says the first day it covers.
    const raw = await StockMovementModel.find({ farmId: owner.farmId, itemId: shavings.id, date: TODAY }).lean();
    expect(raw.map((m) => m.sharedFrom)).toEqual(["2026-11-24", "2026-11-24"]);
    // 24 Nov to 26 Nov: B-old 1,000 then 500 and 500 (2,000 bird-days), B-young 3,000.
    expect(of(old.id)).toBe(0.6);
    expect(of(young.id)).toBe(0.9);
    expect(Object.keys(await shares(shavings.id)).sort()).toEqual(["old", "young"]);
  });

  it("leaves a count as it is for an item logged every day, and with no birds", async () => {
    const { owner, staff, feed, shavings, onHand } = await farm();
    await setLogDaily(owner, feed.id, true);
    await submitCount(staff, { lines: [{ itemId: feed.id, counted: 18 }] }, TODAY);
    const [line] = (await listMovements(owner.farmId, feed.id)).filter((m) => m.source?.kind === "count");
    expect(line).toMatchObject({ type: "adjustment", quantity: -2, batchId: null });
    expect(await onHand(feed.id)).toBe(18);
    // A count dated before either batch was placed: no birds to share it with.
    await submitCount(staff, { date: "2026-10-01", lines: [{ itemId: shavings.id, counted: 9 }] }, TODAY);
    const early = (await listMovements(owner.farmId, shavings.id)).find((m) => m.date === "2026-10-01");
    expect(early).toMatchObject({ type: "adjustment", batchId: null });
  });
});
