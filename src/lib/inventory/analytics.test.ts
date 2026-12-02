import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { inventoryAnalytics, USE_DAYS } from "./analytics";
import { createItem } from "./items";
import { recordMovement } from "./movements";
import { periodRange } from "@/lib/analytics/period";
import type { CurrentUser } from "@/lib/auth/current-user";
import { StockMovementModel } from "@/models/stock-movement";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-28";

describe("inventoryAnalytics", () => {
  it("counts days of feed left as stock over the last seven days' average use (the plan's check)", async () => {
    const owner: CurrentUser = {
      id: String(oid()),
      farmId: String(oid()),
      name: "Ada",
      email: "a@f.com",
      role: "owner",
    };
    const starter = await createItem(owner, { name: "Starter", category: "feed", unit: "bag", unitKg: 25 });
    const grower = await createItem(owner, { name: "Grower", category: "feed", unit: "bag", unitKg: 50 });
    const drug = await createItem(owner, {
      name: "Amprolium",
      category: "medication",
      unit: "sachet",
      reorderLevel: 5,
    });
    const move = (itemId: string, type: string, quantity: number, date: string, unitCostKobo?: number) =>
      type === "purchase"
        ? // Bought stock comes in with its expense: as a purchase writes it.
          StockMovementModel.collection.insertOne({
            farmId: new Types.ObjectId(owner.farmId),
            itemId: new Types.ObjectId(itemId),
            type,
            quantity,
            unitCostKobo,
            date,
            batchId: null,
            createdAt: new Date(`${date}T09:00:00Z`),
            deletedAt: null,
          })
        : recordMovement(
            owner,
            { itemId, type, paidBy: "cash", quantity: Math.abs(quantity), date, unitCostKobo },
            TODAY,
          );
    // Starter: 40 bags at ₦18,000 in October, 20 more at ₦19,800 in November.
    await move(starter.id, "opening", 40, "2026-10-01", 1_800_000);
    await move(starter.id, "purchase", 20, "2026-11-03", 1_980_000);
    // Used: 2 bags a day for the last week (50 kg a day), and 10 bags earlier.
    await move(starter.id, "usage", -10, "2026-11-10");
    for (let d = 22; d <= 28; d++) await move(starter.id, "usage", -2, `2026-11-${d}`);
    // Grower: 10 bags in stock, none used; drugs under their reorder level.
    await move(grower.id, "opening", 10, "2026-11-01", 3_600_000);
    await move(drug.id, "opening", 3, "2026-11-01", 500_000);

    const a = await inventoryAnalytics(owner.farmId, periodRange("month", TODAY), TODAY);
    // 36 bags of Starter (900 kg) and 10 of Grower (500 kg): 1,400 kg; 350 kg used in 7 days.
    expect(a).toMatchObject({ feedKg: 1400, dailyKg: 50 });
    expect(a.daysLeft).toBe(Math.round((a.feedKg / a.dailyKg) * 10) / 10);
    expect(a.daysLeft).toBe(28);
    const s = a.feeds.find((f) => f.name === "Starter")!;
    expect(s).toMatchObject({ onHand: 36, kg: 900, dailyKg: 50, daysLeft: 18 });
    // Grower isn't being used: no end in sight.
    expect(a.feeds.find((f) => f.name === "Grower")!.daysLeft).toBeNull();
    expect(a.usage).toHaveLength(30);
    expect(a.usage.at(-1)).toEqual({ day: TODAY, kg: 50 });
    expect(a.usage.filter((u) => u.kg > 0).length).toBe(USE_DAYS + 1);

    expect(a.reorder).toEqual([{ id: drug.id, name: "Amprolium", unit: "sachet", onHand: 3, reorderLevel: 5 }]);
    // Feed bought in November: 20 at ₦19,800 and 10 at ₦36,000: ₦25,200 a bag on average.
    expect(a.feedCost).toEqual([{ month: "2026-11", kobo: 2_520_000 }]);
    // Worth more now than on 31 October (40 bags of Starter).
    expect(a.startValueKobo).toBe(40 * 1_800_000);
    expect(a.valueKobo).toBeGreaterThan(a.startValueKobo);
    expect(a.values).toEqual([{ month: "2026-11", kobo: a.valueKobo }]);
  });

  it("has no days left without use, and nothing for an empty store", async () => {
    const a = await inventoryAnalytics(String(oid()), periodRange("3m", TODAY), TODAY);
    expect(a).toMatchObject({ valueKobo: 0, feedKg: 0, dailyKg: 0, daysLeft: null, feeds: [], reorder: [] });
    expect(a.values.map((v) => v.kobo)).toEqual([0, 0, 0]);
    expect(a.feedCost.every((c) => c.kobo === null)).toBe(true);
  });
});
