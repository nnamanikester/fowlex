import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { incubationDay, validateSetting } from "./rules";
import { createIncubator } from "./service";
import { createSetting, deleteSetting, eggsToSet, getSetting, listSettings, setChoices } from "./settings";
import { createBatch } from "@/lib/batches/service";
import { createHouse } from "@/lib/houses/service";
import { eggItemId, eggTraysInStock, listMovements, syncOrderEggs } from "@/lib/inventory/movements";
import { createLog } from "@/lib/logs/service";
import { SalesOrderModel } from "@/models/sales-order";
import { actor, seatActors } from "@/test/actors";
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

/** A breeder flock with 900 good eggs logged yesterday, an ordinary flock, and two incubators. */
async function farm() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  const house = await createHouse(owner, { name: "Breeders", capacity: 5000 });
  const flock = (over: Record<string, unknown>) =>
    createBatch(
      owner,
      {
        type: "layer",
        houseId: house.id,
        placedOn: "2026-04-01",
        breed: "Isa Brown",
        delivered: 1000,
        pricePerChickKobo: 70_000,
        pointOfLayAgeDays: 126,
        layWeeks: 52,
        ...over,
      },
      { confirm: true },
      TODAY,
    ).then((r) => r.batch);
  const breeders = await flock({ breeder: true, cocks: 100 });
  const table = await flock({});
  for (const b of [breeders, table])
    await createLog(
      owner,
      { batchId: b.id, date: "2026-11-25", feedKg: 110, eggs: { collected: 930, cracked: 30 } },
      {},
      TODAY,
    );
  const setter = await createIncubator(owner, { name: "Incubator 1", capacity: 1000 });
  const hatcher = await createIncubator(owner, { name: "Hatcher", capacity: 1000, role: "hatcher" });
  const set = (over: Record<string, unknown> = {}) =>
    createSetting(
      owner,
      { flockId: breeders.id, incubatorId: setter.id, collectedOn: "2026-11-25", eggs: 600, ...over },
      TODAY,
    );
  return { owner, breeders, table, setter, hatcher, set };
}

describe("setting rules", () => {
  it("needs the flock, incubator, days and eggs; fresh eggs only", () => {
    const ok = {
      flockId: String(oid()),
      incubatorId: String(oid()),
      collectedOn: "2026-11-25",
      setOn: TODAY,
      eggs: 600,
      notes: "",
    };
    expect(validateSetting(ok, TODAY)).toEqual({});
    const check = (over: Record<string, unknown>) => validateSetting({ ...ok, ...over }, TODAY);
    expect(check({ flockId: "x" }).flockId).toBe("Choose the breeder flock that laid them.");
    expect(check({ incubatorId: "" }).incubatorId).toBe("Choose the incubator.");
    expect(check({ setOn: "soon" }).setOn).toBe("Choose the day they're set.");
    expect(check({ setOn: "2026-11-27" }).setOn).toBe("Set them today or an earlier day, not the future.");
    expect(check({ setOn: "2026-10-01" }).setOn).toBe("Use a day within the last three weeks.");
    expect(check({ collectedOn: 5 }).collectedOn).toBe("Choose the day they were collected.");
    expect(check({ collectedOn: "2026-11-27", setOn: TODAY }).collectedOn).toBe(
      "They're collected before they're set.",
    );
    expect(check({ collectedOn: "2026-11-10" }).collectedOn).toBe(
      "Eggs kept more than 14 days rarely hatch. Set fresher ones.",
    );
    expect(check({ eggs: 0 }).eggs).toBe("Enter how many eggs, as a whole number.");
    expect(check({ eggs: 2_000_000 }).eggs).toBe("Use at most 1,000,000 eggs.");
    expect(check({ notes: 3 }).notes).toBe("Enter text.");
    expect(check({ notes: "x".repeat(501) }).notes).toBe("Use at most 500 characters.");
    expect(incubationDay("2026-11-20", TODAY)).toBe(6);
  });
});

describe("setting eggs", () => {
  it("offers the breeder flocks (with their breed, for the batch a hatch makes), their days of eggs and the incubators' room", async () => {
    const { owner, breeders, setter, hatcher, set } = await farm();
    await set({ eggs: 400 });
    const choices = await setChoices(owner.farmId, TODAY);
    expect(choices.flocks).toEqual([
      {
        id: breeders.id,
        code: breeders.code,
        breed: "Isa Brown",
        days: [{ date: "2026-11-25", good: 900, left: 500 }],
      },
    ]);
    expect(choices.incubators).toEqual([{ id: setter.id, name: "Incubator 1", capacity: 1000, room: 600 }]);
    // A setter-hatcher hatches too.
    expect(choices.hatchers.map((h) => h.id).sort()).toEqual([hatcher.id, setter.id].sort());
  });

  it("sets 600 eggs: the egg stock falls by 20 trays, and they hatch 21 days on", async () => {
    const { owner, breeders, set } = await farm();
    // The farm sells eggs at ₦3,000 a tray: that's what the eggs set are worth.
    await SalesOrderModel.collection.insertOne({
      businessId: new Types.ObjectId(owner.businessId),
      customerId: oid(),
      number: "SO-1",
      deliveryDate: "2026-11-20",
      deliveredOn: "2026-11-20",
      status: "delivered",
      lines: [],
      eggLines: [{ trays: 10, priceKobo: 300_000 }],
      deliveryKobo: 0,
      totalKobo: 3_000_000,
      deletedAt: null,
    });
    // Two flocks' 900 good eggs each: 60 trays.
    expect(await eggTraysInStock(owner.farmId)).toBe(60);
    const setting = await set();
    expect(setting).toMatchObject({
      number: "S-2026-01",
      flockCode: breeders.code,
      incubatorName: "Incubator 1",
      setOn: TODAY,
      hatchOn: "2026-12-17",
      eggs: 600,
      status: "incubating",
      day: 0,
      eggValueKobo: 6_000_000,
    });
    expect(await eggTraysInStock(owner.farmId)).toBe(40);
    const moves = await listMovements(owner.farmId, await eggItemId(null, owner));
    expect(moves.find((m) => m.type === "set")).toMatchObject({ quantity: -20, date: TODAY });
    expect(await eggsToSet(owner.farmId, breeders.id, "2026-11-25")).toEqual({ good: 900, left: 300 });
    expect((await listSettings(owner.farmId, "2026-12-01"))[0]).toMatchObject({ number: "S-2026-01", day: 5 });

    // Taken back: the eggs return to stock.
    await deleteSetting(owner, setting.id);
    expect(await eggTraysInStock(owner.farmId)).toBe(60);
    expect(await getSetting(owner.farmId, setting.id)).toBeNull();
    expect(await refusal(deleteSetting(owner, setting.id))).toMatchObject({ status: 404 });
  });

  it("won't set an ordinary flock's eggs, in a hatcher, past the incubator's room or the day's eggs", async () => {
    const { owner, table, hatcher, setter, set } = await farm();
    expect(await refusal(set({ flockId: table.id }))).toMatchObject({
      status: 400,
      code: "not_breeder",
      field: "flockId",
      message: `Only a breeder flock's eggs hatch: ${table.code} has no cocks. Mark it as a breeder flock first.`,
    });
    expect(await refusal(set({ flockId: String(oid()) }))).toMatchObject({ field: "flockId" });
    expect(await refusal(set({ incubatorId: hatcher.id }))).toMatchObject({ code: "hatcher", field: "incubatorId" });
    expect(await refusal(set({ incubatorId: String(oid()) }))).toMatchObject({ field: "incubatorId" });
    expect(await refusal(set({ collectedOn: "2026-11-24" }))).toMatchObject({
      code: "not_enough_eggs",
      message: expect.stringContaining("has no good eggs logged that day"),
    });
    await set({ eggs: 700 });
    expect(await refusal(set({ eggs: 400 }))).toMatchObject({
      status: 409,
      code: "incubator_full",
      message: "Incubator 1 has room for 300 more eggs; this is 400.",
    });
    // Room elsewhere, but only 200 of that day's 900 good eggs are left.
    const big = await createIncubator(owner, { name: "Incubator 2", capacity: 5000 });
    expect(await refusal(set({ eggs: 250, incubatorId: big.id }))).toMatchObject({
      code: "not_enough_eggs",
      message: expect.stringContaining("200 good eggs left to set from that day"),
    });
    // A small incubator filled to the brim takes no more.
    const small = await createIncubator(owner, { name: "Small", capacity: 100 });
    await set({ eggs: 100, incubatorId: small.id });
    expect(await refusal(set({ eggs: 1, incubatorId: small.id }))).toMatchObject({ message: "Small is full." });
    expect(setter.name).toBe("Incubator 1");
  });

  it("never sets more eggs than are in stock", async () => {
    const { owner, breeders, setter } = await farm();
    // All 60 trays sold: nothing in stock to set, though the log has them.
    await SalesOrderModel.collection.insertOne({
      businessId: new Types.ObjectId(owner.businessId),
      customerId: oid(),
      number: "SO-2",
      deliveryDate: TODAY,
      deliveredOn: TODAY,
      status: "delivered",
      lines: [],
      eggLines: [{ trays: 60, priceKobo: 300_000 }],
      deliveryKobo: 0,
      totalKobo: 1,
      deletedAt: null,
    });
    const order = await SalesOrderModel.findOne({ businessId: owner.businessId, number: "SO-2" }).lean();
    await syncOrderEggs(owner, { ...order!, trays: 60 } as never);
    expect(
      await refusal(
        createSetting(
          owner,
          { flockId: breeders.id, incubatorId: setter.id, collectedOn: "2026-11-25", eggs: 30 },
          TODAY,
        ),
      ),
    ).toMatchObject({ code: "not_enough_eggs", message: "Only 0 eggs are in stock." });
  });
});
