import { describe, expect, it } from "vitest";

import { canSetEggs, hensPerCock, MATING, validateBatch } from "./rules";
import { createBatch, getBatch, updateBatch } from "./service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createHouse } from "@/lib/houses/service";
import { validateLog } from "@/lib/logs/rules";
import { createLog, listLogs, updateLog } from "@/lib/logs/service";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-26";
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string; message: string }) => ({
      status: e.status,
      code: e.code,
      field: e.field,
      message: e.message,
    }),
  );

const layer = {
  type: "layer",
  placedOn: "2026-04-01",
  breed: "Isa Brown",
  delivered: 1000,
  deadOnArrival: 0,
  freeExtras: 0,
  pricePerChickKobo: 70_000,
  supplierName: "",
  ageAtPlacementDays: 0,
  targetSellAgeDays: 42,
  targetWeightGrams: 2200,
  pointOfLayAgeDays: 126,
  layWeeks: 52,
  notes: "",
};

describe("breeder flock rules", () => {
  it("counts hens to a cock, and only a breeder flock's eggs can be set", () => {
    expect(hensPerCock(1000, 100)).toBe(10);
    expect(hensPerCock(950, 74)).toBe(12.8);
    expect(hensPerCock(1000, 0)).toBeNull();
    expect(MATING).toEqual({ hensPerCock: 10, most: 12 });
    expect(canSetEggs({ type: "layer", breeder: true })).toBe(true);
    expect(canSetEggs({ type: "layer", breeder: false })).toBe(false);
    expect(canSetEggs({ type: "broiler", breeder: true })).toBe(false);
  });

  it("needs the cocks for a breeder flock, never more than the hens", () => {
    const check = (over: Record<string, unknown>) => validateBatch({ ...layer, houseId: "h", ...over }, TODAY);
    expect(check({ breeder: true, cocks: 100 })).toEqual({});
    expect(check({ breeder: false, cocks: 0 })).toEqual({});
    expect(check({ breeder: true, cocks: 0 }).cocks).toBe("Enter how many cocks are with the hens.");
    expect(check({ breeder: true, cocks: 1.5 }).cocks).toBe("Enter how many cocks are with the hens.");
    expect(check({ breeder: true, cocks: 1001 }).cocks).toBe("There can't be more cocks than hens.");
    expect(check({ breeder: "yes" }).breeder).toBe("Choose yes or no.");
  });

  it("logs cocks that died only for a breeder flock, never more than are left", () => {
    const log = { batchId: "b", date: TODAY, deaths: 0, culls: 0, sold: 0, feedKg: 0, feedType: "", notes: "" };
    expect(validateLog({ ...log, cockDeaths: 2 }, { today: TODAY, breeder: true, cocksBefore: 5 })).toEqual({});
    expect(validateLog(log, { today: TODAY, breeder: false })).toEqual({});
    expect(validateLog({ ...log, cockDeaths: 1 }, { today: TODAY, breeder: false }).cockDeaths).toBe(
      "Cocks are logged for breeder flocks only.",
    );
    expect(validateLog({ ...log, cockDeaths: 6 }, { today: TODAY, breeder: true, cocksBefore: 5 }).cockDeaths).toBe(
      "Only 5 cocks were left.",
    );
    expect(validateLog({ ...log, cockDeaths: -1 }, { today: TODAY }).cockDeaths).toBe(
      "Enter 0 or more, as a whole number.",
    );
  });
});

describe("a breeder flock", () => {
  async function farm() {
    const owner: CurrentUser = {
      id: String(oid()),
      farmId: String(oid()),
      name: "Ada",
      email: "a@f.com",
      role: "owner",
    };
    const house = await createHouse(owner, { name: "Breeders", capacity: 5000 });
    return { owner, house };
  }

  it("keeps its cocks, loses them through the daily log, and edits back to an ordinary flock", async () => {
    const { owner, house } = await farm();
    const { batch } = await createBatch(
      owner,
      { ...layer, houseId: house.id, breeder: true, cocks: 100 },
      { confirm: true },
      TODAY,
    );
    expect(batch).toMatchObject({ breeder: true, cocks: 100, liveCocks: 100 });

    const { log } = await createLog(
      owner,
      { batchId: batch.id, date: "2026-11-25", deaths: 3, cockDeaths: 2, feedKg: 110 },
      {},
      TODAY,
    );
    expect(log.cockDeaths).toBe(2);
    let now = (await getBatch(owner.farmId, batch.id, TODAY))!;
    // Deaths are the hens; the cocks are counted on their own.
    expect(now).toMatchObject({ liveBirds: 997, liveCocks: 98 });
    expect(now.totals.cockDeaths).toBe(2);
    expect(
      await refusal(createLog(owner, { batchId: batch.id, date: TODAY, cockDeaths: 99, feedKg: 110 }, {}, TODAY)),
    ).toMatchObject({ status: 400, field: "cockDeaths", message: "Only 98 cocks were left." });
    // Editing the log counts its own cocks as still there.
    await updateLog(owner, log.id, { ...log, cockDeaths: 100 }, log.version, TODAY);
    expect((await listLogs(owner.farmId, batch.id))[0].cockDeaths).toBe(100);
    now = (await getBatch(owner.farmId, batch.id, TODAY))!;
    expect(now.liveCocks).toBe(0);

    const plain = await updateBatch(
      owner,
      batch.id,
      { ...layer, houseId: house.id, breeder: false, cocks: 40 },
      { version: now.version, confirm: true },
      TODAY,
    );
    expect(plain).toMatchObject({ breeder: false, cocks: 0, liveCocks: 0 });
  });

  it("is a layer flock only: broilers and ordinary layers have no cocks, and can't log them", async () => {
    const { owner, house } = await farm();
    const { batch: broilers } = await createBatch(
      owner,
      { ...layer, type: "broiler", houseId: house.id, breeder: true, cocks: 50 },
      { confirm: true },
      TODAY,
    );
    expect(broilers).toMatchObject({ breeder: false, cocks: 0 });
    const { batch: hens } = await createBatch(owner, { ...layer, houseId: house.id }, { confirm: true }, TODAY);
    expect(hens).toMatchObject({ breeder: false, cocks: 0, liveCocks: 0 });
    expect(
      await refusal(createLog(owner, { batchId: hens.id, date: TODAY, cockDeaths: 1, feedKg: 110 }, {}, TODAY)),
    ).toMatchObject({ field: "cockDeaths", message: "Cocks are logged for breeder flocks only." });
  });
});
