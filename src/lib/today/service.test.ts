import { describe, expect, it } from "vitest";

import { today, todayFarm, todayFeed, todayNeeds, todayOwed, todaySales, weekOf } from "./service";
import { periodRange } from "@/lib/analytics/period";
import { listBatches } from "@/lib/batches/service";
import { inventoryAnalytics } from "@/lib/inventory/analytics";
import { listItems } from "@/lib/inventory/items";
import { invoiceAnalytics } from "@/lib/invoices/analytics";
import { createLog } from "@/lib/logs/service";
import { orderSums } from "@/lib/sales/service";
import { actor } from "@/test/actors";
import { seedDemoFarm } from "@/test/demo-farm";
import { setupTestDb } from "@/test/db";

setupTestDb();

const DAY = "2026-12-21";
// The demo farm is a year of a real farm's records: slow to seed under coverage, as its own test allows.
const SEEDING = 120_000;

async function farm() {
  const { businessId, farmId } = await seedDemoFarm(DAY);
  const as = (role: "owner" | "staff" | "sales") => actor({ businessId, farmId, role });
  return { businessId, farmId, as };
}

describe("today at a glance (12.3)", () => {
  it(
    "shows each part as the number its own screen shows, for the same farm and day",
    async () => {
      const { businessId, farmId, as } = await farm();
      const data = await today(as("owner"), DAY);
      const growing = (await listBatches(farmId, DAY)).filter(
        (b) => (b.phase === "active" || b.phase === "selling") && b.placedOn <= DAY,
      );
      expect(data.birds!.alive).toBe(growing.reduce((n, b) => n + b.liveBirds, 0));
      expect(data.birds!.alive).toBeGreaterThan(0);
      expect(data.feed!.daysLeft).toBe((await inventoryAnalytics(farmId, periodRange("month", DAY), DAY)).daysLeft);
      expect(data.week).toEqual({ from: "2026-12-15", to: DAY });
      const sold = await orderSums(businessId, { period: data.week });
      expect(data.sales).toEqual({ kobo: sold.totalKobo, birds: sold.birds });
      const invoices = await invoiceAnalytics(businessId, periodRange("month", DAY), DAY);
      expect(data.owed).toEqual({
        kobo: invoices.owedKobo,
        overdue: invoices.overdue,
        overdueKobo: invoices.overdueKobo,
      });
      // Broilers only: no eggs part.
      expect(data.eggs).toBeNull();
    },
    SEEDING,
  );

  it(
    "counts the day's log: houses still to log, deaths and feed today, and what needs someone",
    async () => {
      const { farmId, as } = await farm();
      const owner = as("owner");
      const before = await today(owner, DAY);
      expect(before.logged).toMatchObject({ houses: 2, done: 0 });
      expect(before.birds!.diedToday).toBe(0);
      const [first, second] = (await listBatches(farmId, DAY)).filter(
        (b) => b.phase === "active" || b.phase === "selling",
      );
      // A log of each, saved on a phone and waiting to send, does it (18.2).
      expect(before.needs[0]).toEqual({
        key: "log",
        text: "2 houses not logged today",
        href: "/log",
        onPhone: { url: "/api/logs", date: DAY, batchIds: expect.arrayContaining([first.id, second.id]) },
      });
      const feed = (await listItems(farmId)).find((i) => i.category === "feed")!;
      await createLog(owner, { batchId: first.id, date: DAY, deaths: 4, feedKg: 120, feedItemId: feed.id }, {}, DAY);
      const half = await today(owner, DAY);
      expect(half.logged).toEqual({ houses: 2, done: 1, missing: [second.houseName] });
      expect(half.birds!.diedToday).toBe(4);
      expect(half.feed!.usedTodayKg).toBe(120);
      expect(half.needs[0]).toEqual({
        key: "log",
        text: `${second.houseName} not logged today`,
        href: "/log",
        onPhone: { url: "/api/logs", date: DAY, batchIds: [second.id] },
      });

      await createLog(owner, { batchId: second.id, date: DAY, deaths: 0, feedKg: 80, feedItemId: feed.id }, {}, DAY);
      const done = await today(owner, DAY);
      expect(done.logged!.missing).toEqual([]);
      expect(done.needs.map((n) => n.key)).not.toContain("log");
    },
    SEEDING,
  );

  it(
    "shows each person only the parts they may open",
    async () => {
      const { as } = await farm();
      const hand = await today(as("staff"), DAY);
      expect(hand.birds).not.toBeNull();
      expect(hand.logged).not.toBeNull();
      expect(hand.feed).not.toBeNull();
      expect(hand.sales).toBeNull();
      expect(hand.owed).toBeNull();
      expect(hand.needs.map((n) => n.key)).not.toContain("overdue");

      const seller = await today(as("sales"), DAY);
      expect(seller.sales).not.toBeNull();
      expect(seller.owed).not.toBeNull();
      // Sales can't log: the houses to log open the batches instead.
      expect(seller.needs.find((n) => n.key === "log")?.href).toBe("/batches");
    },
    SEEDING,
  );

  it("gives each part its own loader, and nothing to someone who may open none of them", async () => {
    const buyer = actor({ role: "customer" });
    expect(await todayFarm(buyer, DAY)).toEqual({ birds: null, logged: null, eggs: null });
    expect(await todayFeed(buyer, DAY)).toBeNull();
    expect(await todaySales(buyer, DAY)).toBeNull();
    expect(await todayOwed(buyer, DAY)).toBeNull();
    expect(await todayNeeds(buyer, DAY)).toEqual([]);
    expect(weekOf(DAY)).toEqual({ from: "2026-12-15", to: DAY });
  });
});
