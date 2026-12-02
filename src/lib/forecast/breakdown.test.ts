import { describe, expect, it } from "vitest";

import { costsByKind } from "./breakdown";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { createExpense } from "@/lib/expenses/service";
import { monthPnl } from "@/lib/finance/pnl";
import { createHouse } from "@/lib/houses/service";
import { createItem } from "@/lib/inventory/items";
import { recordMovement } from "@/lib/inventory/movements";
import { createLog } from "@/lib/logs/service";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-28";

describe("costsByKind", () => {
  it("splits each month's costs by kind, adding up to its profit and loss", async () => {
    const owner: CurrentUser = {
      id: String(oid()),
      farmId: String(oid()),
      name: "Ada",
      email: "a@f.com",
      role: "owner",
    };
    const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
    const { batch } = await createBatch(
      owner,
      {
        houseId: house.id,
        placedOn: "2026-10-20",
        breed: "Ross 308",
        delivered: 1000,
        pricePerChickKobo: 85_000,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
      },
      { confirm: true },
      TODAY,
    );
    const feed = await createItem(owner, { name: "Starter", category: "feed", unit: "bag", unitKg: 25 });
    await recordMovement(
      owner,
      { itemId: feed.id, type: "opening", paidBy: "cash", quantity: 50, unitCostKobo: 1_800_000, date: "2026-10-19" },
      TODAY,
    );
    await createLog(owner, { batchId: batch.id, date: "2026-11-10", feedKg: 100, feedItemId: feed.id }, {}, TODAY);
    const spend = (date: string, category: string, amountKobo: number, batchId?: string) =>
      createExpense(
        owner,
        { date, category, description: category, amountKobo, payeeName: "", method: "cash", batchId },
        {},
        TODAY,
      );
    await spend("2026-11-12", "labour", 6_000_000, batch.id);
    await spend("2026-11-05", "rent", 10_000_000);
    await spend("2026-10-25", "medication", 900_000, batch.id);

    const [oct, nov] = await costsByKind(owner.farmId, ["2026-10", "2026-11"], TODAY);
    // November: 4 bags of feed used (₦72,000), the catchers, and the rent shared out.
    expect(nov).toMatchObject({
      month: "2026-11",
      feed: 7_200_000,
      labour: 6_000_000,
      chicks: 0,
      sharedKobo: 10_000_000,
    });
    // October: the chicks when placed, and the drugs.
    expect(oct).toMatchObject({ chicks: 85_000_000, medication: 900_000, feed: 0 });
    for (const m of [oct, nov]) {
      const total = m.chicks + m.feed + m.medication + m.labour + m.other + m.sharedKobo;
      expect(total).toBe((await monthPnl(owner.farmId, m.month, "accrual", TODAY)).costKobo);
    }
  });
});
