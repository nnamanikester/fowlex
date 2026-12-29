import { describe, expect, it } from "vitest";

import { inventoryAnalytics } from "./analytics";
import { countedFeed } from "./batch-feed";
import { submitCount } from "./counts";
import { createItem } from "./items";
import { InventoryItemModel } from "@/models/inventory-item";
import { recordMovement } from "./movements";
import { periodRange } from "@/lib/analytics/period";
import { batchKpis, feedWords, withCountedFeed } from "@/lib/batches/kpis";
import { createBatch } from "@/lib/batches/service";
import { createHouse } from "@/lib/houses/service";
import { createLog, listLogs } from "@/lib/logs/service";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-26";

/** One broiler batch placed 22 Oct (1,000 birds) and 40 bags of 25 kg feed in the store from 19 Nov. */
async function farm() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  const { batch } = await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: "2026-10-22",
      breed: "Ross 308",
      delivered: 1000,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 49,
      targetWeightGrams: 2200,
    },
    {},
    "2026-10-22",
  );
  const feed = await createItem(owner, { name: "Finisher feed", category: "feed", unit: "bag", unitKg: 25 });
  await recordMovement(
    owner,
    { itemId: feed.id, type: "opening", paidBy: "cash", quantity: 40, unitCostKobo: 2_000_000, date: "2026-11-19" },
    TODAY,
  );
  return { owner, batch, feed };
}

describe("feed from the counts", () => {
  it("before any count, says about what the birds ate from their age and number", async () => {
    const { owner, batch } = await farm();
    const cf = (await countedFeed(owner.farmId, [batch.id], TODAY)).get(batch.id)!;
    expect(cf).toMatchObject({ counts: true, lastCount: null, sharedKg: 0 });
    // Since the feed came in on 19 Nov: 8 days of 1,000 birds in their fifth week, around 170 g a day.
    expect(cf.aboutKg).toBeGreaterThan(1200);
    expect(cf.aboutKg).toBeLessThan(1700);
    expect(feedWords(cf)?.text).toMatch(
      /^No feed counted yet: about [\d,]+ kg so far from what birds of their age eat/,
    );
    // The batch's feed reads it, as "about".
    const k = batchKpis({ placed: 1000, placedOn: "2026-10-22", ageAtPlacementDays: 0 }, withCountedFeed([], cf));
    expect(k.feedKg).toBe(cf.aboutKg);
  });

  it("after a count, the batch's feed is its shares, said to come from counts, and FCR reads them", async () => {
    const { owner, batch, feed } = await farm();
    // 12 bags (300 kg) gone by 26 Nov: all the one batch's. Weighed the same day.
    await submitCount(owner, { lines: [{ itemId: feed.id, counted: 28 }] }, TODAY);
    await createLog(owner, { batchId: batch.id, date: TODAY, avgWeightGrams: 2000 }, {}, TODAY);
    const cf = (await countedFeed(owner.farmId, [batch.id], TODAY)).get(batch.id)!;
    expect(cf).toMatchObject({ counts: true, lastCount: TODAY, sharedKg: 300, aboutKg: 0 });
    // Spread over the week it covers, 20 to 26 Nov.
    expect(cf.entries.map((e) => e.date)).toEqual([
      "2026-11-20",
      "2026-11-21",
      "2026-11-22",
      "2026-11-23",
      "2026-11-24",
      "2026-11-25",
      "2026-11-26",
    ]);
    expect(feedWords(cf)).toEqual({ text: "Feed from counts, last on 26 Nov 2026.", about: false });
    const logs = withCountedFeed(await listLogs(owner.farmId, batch.id), cf);
    const k = batchKpis({ placed: 1000, placedOn: "2026-10-22", ageAtPlacementDays: 0 }, logs);
    expect(k.feedKg).toBe(300);
    expect(k.feedPerBirdKg).toBe(0.3);

    // Two days on, about what they ate since, until the next count.
    const later = (await countedFeed(owner.farmId, [batch.id], "2026-11-28")).get(batch.id)!;
    expect(later.sharedKg).toBe(300);
    expect(later.aboutKg).toBeGreaterThan(300);
    expect(feedWords(later)?.text).toMatch(/^Feed from counts, last on 26 Nov 2026, and about [\d,]+ kg since/);
  });

  it("says nothing for a farm with no counted feed", async () => {
    const { owner, batch, feed } = await farm();
    await InventoryItemModel.updateOne({ _id: feed.id }, { $set: { archived: true } });
    const cf = (await countedFeed(owner.farmId, [batch.id], TODAY)).get(batch.id)!;
    expect(cf).toMatchObject({ counts: false, aboutKg: 0, entries: [] });
    expect(feedWords(cf)).toBeNull();
    expect((await countedFeed(owner.farmId, ["nope"], TODAY)).get("nope")).toMatchObject({ counts: false });
  });

  it("works out days of feed left from the use between counts, about what's gone since", async () => {
    const { owner, feed } = await farm();
    await submitCount(owner, { lines: [{ itemId: feed.id, counted: 26 }] }, TODAY);
    // 14 bags (350 kg) in the 7 days since 19 Nov: 50 kg a day.
    const now = await inventoryAnalytics(owner.farmId, periodRange("month", TODAY), TODAY);
    expect(now).toMatchObject({ feedKg: 650, leftKg: 650, dailyKg: 50, daysLeft: 13, lastCount: TODAY, about: false });
    // Four days on with no count: about 200 kg more gone.
    const later = await inventoryAnalytics(owner.farmId, periodRange("month", "2026-11-30"), "2026-11-30");
    expect(later).toMatchObject({ feedKg: 650, leftKg: 450, dailyKg: 50, daysLeft: 9, about: true });
    expect(later.feeds[0]).toMatchObject({ lastCount: TODAY, leftKg: 450, about: true });
    // The week's use shows a day at a time, not all on the count's day.
    expect(later.usage.filter((u) => u.kg > 0).map((u) => u.kg)).toEqual([50, 50, 50, 50, 50, 50, 50]);
    // Counted again the same day, one bag fewer: still the week's use, not a day's.
    await submitCount(owner, { lines: [{ itemId: feed.id, counted: 25 }] }, TODAY);
    const recount = await inventoryAnalytics(owner.farmId, periodRange("month", TODAY), TODAY);
    expect(recount.dailyKg).toBe(53.6);
  });

  it("before the first count with nothing used by hand, the days left are about the birds' intake", async () => {
    const { owner } = await farm();
    const a = await inventoryAnalytics(owner.farmId, periodRange("month", TODAY), TODAY);
    expect(a.about).toBe(true);
    expect(a.dailyKg).toBeGreaterThan(150);
    expect(a.daysLeft).toBe(Math.round((1000 / a.dailyKg) * 10) / 10);
  });
});
