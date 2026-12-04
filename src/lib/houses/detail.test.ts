import { describe, expect, it } from "vitest";

import { houseDetail } from "./detail";
import { createHouse } from "./service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { BatchModel } from "@/models/batch";
import { DailyLogModel } from "@/models/daily-log";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-12-04";

async function farm() {
  const owner: CurrentUser = { id: String(oid()), farmId: String(oid()), name: "Ada", email: "a@f.com", role: "owner" };
  const house = await createHouse(owner, { name: "House 1", capacity: 2000, floorAreaSqm: 200, notes: "By the gate" });
  const place = async (placedOn: string, delivered: number) =>
    (
      await createBatch(
        owner,
        {
          houseId: house.id,
          placedOn,
          breed: "Ross 308",
          delivered,
          pricePerChickKobo: 0,
          targetSellAgeDays: 42,
          targetWeightGrams: 2200,
        },
        { confirm: true },
        TODAY,
      )
    ).batch;
  return { owner, house, place };
}

describe("a house's page", () => {
  it("shows the batches in it, how full it is, what they need, and the batches it has held", async () => {
    const { owner, house, place } = await farm();
    // Gone: placed in August, out on 20 October, 50 of its 1,000 lost.
    const gone = await place("2026-08-20", 1000);
    await DailyLogModel.create({ farmId: owner.farmId, batchId: gone.id, date: "2026-09-01", deaths: 40, culls: 10 });
    await BatchModel.updateOne({ _id: gone.id }, { status: "closed", closedOn: "2026-10-20" });
    // In it now: 1,500 birds on day 7 (a vaccine due), and 300 chicks booked for next week.
    const now = await place("2026-11-27", 1500);
    await place("2026-12-10", 300);

    const d = (await houseDetail(owner.farmId, house.id, TODAY))!;
    expect(d.house).toMatchObject({ name: "House 1", capacity: 2000, notes: "By the gate" });
    expect(d.current.map((b) => [b.code, b.phase])).toEqual([
      [now.code, "active"],
      [expect.any(String), "planned"],
    ]);
    // Booked chicks aren't in it yet: 1,500 of 2,000.
    expect(d.fullPct).toBe(75);
    expect(d.birdsPerSqm).toBe(7.5);
    expect(d.alerts.map((a) => [a.code, a.kind])).toEqual([[now.code, "vaccine-due"]]);
    expect(d.past).toEqual([
      {
        id: gone.id,
        code: gone.code,
        type: "broiler",
        placedOn: "2026-08-20",
        closedOn: "2026-10-20",
        days: 61,
        placed: 1000,
        lost: 50,
        mortalityPct: 5,
      },
    ]);
    expect(d.empty).toBeNull();
    expect(d).toMatchObject({ batchesEver: 3, birdsEver: 2800 });
  });

  it("says how long it has stood empty, and nothing for another farm's house", async () => {
    const { owner, house, place } = await farm();
    const gone = await place("2026-09-01", 500);
    await BatchModel.updateOne({ _id: gone.id }, { status: "closed", closedOn: "2026-11-20" });
    const d = (await houseDetail(owner.farmId, house.id, TODAY))!;
    expect(d.current).toEqual([]);
    expect(d.empty).toEqual({ since: "2026-11-20", days: 14 });
    expect(d.fullPct).toBe(0);

    // Never used, no floor area: empty since never, density unknown.
    const bare = await createHouse(owner, { name: "House 2", capacity: 1000 });
    expect(await houseDetail(owner.farmId, bare.id, TODAY)).toMatchObject({ empty: null, birdsPerSqm: null, past: [] });
    expect(await houseDetail(String(oid()), house.id, TODAY)).toBeNull();
  });
});
