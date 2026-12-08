import { describe, expect, it } from "vitest";

import { batchLines } from "./compare";
import { createBatch } from "./service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createExpense } from "@/lib/expenses/service";
import { createHouse } from "@/lib/houses/service";
import { createLog } from "@/lib/logs/service";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-26";

describe("the batches side by side", () => {
  it("gives each batch its birds, health and growth, and its money only to those who see it", async () => {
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
    await createLog(
      owner,
      { batchId: batch.id, date: "2026-11-20", deaths: 40, sick: 12, culls: 10, avgWeightGrams: 1800 },
      {},
      TODAY,
    );
    await createExpense(
      owner,
      {
        date: "2026-10-20",
        category: "chicks",
        description: "Chicks",
        amountKobo: 85_000_000,
        payeeName: "",
        method: "cash",
        batchId: batch.id,
      },
      {},
      TODAY,
    );

    const [line] = await batchLines(owner.farmId, { money: true }, TODAY);
    expect(line).toMatchObject({
      id: batch.id,
      code: batch.code,
      houseName: "House 1",
      phase: "active",
      placed: 1000,
      liveBirds: 950,
      lost: 50,
      sick: 12,
      diedPct: 5,
      weightGrams: 1800,
      targetWeightGrams: 2200,
      money: { costKobo: expect.any(Number), salesKobo: 0, covered: false },
    });
    // The chicks alone cost ₦850 each; shared costs may add to that.
    expect(line.money!.perChickKobo).toBeGreaterThanOrEqual(85_000);
    expect(line.money!.breakEvenKobo).toBeGreaterThan(0);

    const [noMoney] = await batchLines(owner.farmId, { money: false }, TODAY);
    expect(noMoney.money).toBeNull();
    expect(await batchLines(String(oid()), { money: true }, TODAY)).toEqual([]);
  });
});
