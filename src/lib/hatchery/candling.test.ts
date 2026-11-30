import { describe, expect, it } from "vitest";

import { fertility, validateCandling, validateTransfer } from "./rules";
import { createIncubator } from "./service";
import { createSetting, deleteSetting, recordCandling, recordTransfer } from "./settings";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { createHouse } from "@/lib/houses/service";
import { eggTraysInStock } from "@/lib/inventory/movements";
import { createLog } from "@/lib/logs/service";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const SET = "2026-11-10";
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

/** 600 eggs from a breeder flock set on 10 November, with a setter and a hatcher. */
async function farm() {
  const owner: CurrentUser = { id: String(oid()), farmId: String(oid()), name: "Ada", email: "a@f.com", role: "owner" };
  const house = await createHouse(owner, { name: "Breeders", capacity: 5000 });
  const { batch } = await createBatch(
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
      breeder: true,
      cocks: 100,
    },
    { confirm: true },
    SET,
  );
  await createLog(
    owner,
    { batchId: batch.id, date: "2026-11-09", feedKg: 110, eggs: { collected: 900, cracked: 0 } },
    {},
    SET,
  );
  const setter = await createIncubator(owner, { name: "Setter", capacity: 1000, role: "setter" });
  const hatcher = await createIncubator(owner, { name: "Hatcher", capacity: 1000, role: "hatcher" });
  const setting = await createSetting(
    owner,
    { flockId: batch.id, incubatorId: setter.id, collectedOn: "2026-11-09", eggs: 600 },
    SET,
  );
  return { owner, setter, hatcher, setting };
}

describe("candling rules", () => {
  it("works out fertility, and keeps candling and the move to the hatcher to their days", () => {
    expect(fertility(600, 48)).toBe(92);
    expect(fertility(600, 0)).toBe(100);
    expect(fertility(0, 0)).toBeNull();
    const s = { setOn: SET, eggs: 600 };
    const ok = { on: "2026-11-17", clear: 48, earlyDead: 6, clearsTo: "sold" };
    expect(validateCandling(ok, s, "2026-11-20")).toEqual({});
    const c = (over: Record<string, unknown>) => validateCandling({ ...ok, ...over }, s, "2026-11-20");
    expect(c({ on: "x" }).on).toBe("Choose the day you candled.");
    expect(c({ on: "2026-11-21" }).on).toBe("Candle today or an earlier day, not the future.");
    expect(c({ on: "2026-11-12" }).on).toBe("Candle from day 5: before that, the embryos are too small to see.");
    expect(validateCandling({ ...ok, on: "2026-12-01" }, s, "2026-12-05").on).toBe("That's hatch day or after.");
    expect(c({ clear: -1 }).clear).toBe("Enter the clear eggs, 0 if none.");
    expect(c({ earlyDead: 1.5 }).earlyDead).toBe("Enter the early dead, 0 if none.");
    expect(c({ clear: 590, earlyDead: 20 }).earlyDead).toBe("Clear and dead add up to more than the 600 eggs set.");
    expect(c({ clearsTo: "eaten" }).clearsTo).toBe("Choose whether the clears are sold.");

    const t = { on: "2026-11-28", lateDead: 10, hatcherId: null };
    const tr = (over: Record<string, unknown>) =>
      validateTransfer({ ...t, ...over }, { setOn: SET, eggsIn: 546 }, "2026-11-30");
    expect(tr({})).toEqual({});
    expect(tr({ on: "" }).on).toBe("Choose the day they moved.");
    expect(tr({ on: "2026-12-01" }).on).toBe("Use today or an earlier day, not the future.");
    expect(tr({ on: "2026-11-20" }).on).toBe("Eggs move to the hatcher from day 16, usually day 18.");
    expect(validateTransfer({ ...t, on: "2026-12-01" }, { setOn: SET, eggsIn: 546 }, "2026-12-02").on).toBe(
      "That's hatch day or after.",
    );
    expect(tr({ lateDead: -2 }).lateDead).toBe("Enter the late dead, 0 if none.");
    expect(tr({ lateDead: 547 }).lateDead).toBe("Only 546 eggs are still in.");
    expect(tr({ hatcherId: "nope" }).hatcherId).toBe("Choose the hatcher again.");
  });
});

describe("candling a setting", () => {
  it("takes 48 clears out of 600 eggs: 92% fertile, and the clears sold go back into stock", async () => {
    const { owner, setting } = await farm();
    expect(await eggTraysInStock(owner.farmId)).toBe(10);
    const candled = await recordCandling(
      owner,
      setting.id,
      { on: "2026-11-17", clear: 48, earlyDead: 12, clearsTo: "sold" },
      setting.version,
      "2026-11-17",
    );
    expect(candled).toMatchObject({
      fertility: 92,
      eggsIn: 540,
      candling: { on: "2026-11-17", clear: 48, earlyDead: 12, clearsTo: "sold" },
    });
    expect(await eggTraysInStock(owner.farmId)).toBe(11.6);
    // Counted again, the clears are thrown away: nothing comes back.
    const again = await recordCandling(
      owner,
      setting.id,
      { on: "2026-11-17", clear: 50, earlyDead: 12, clearsTo: "discarded" },
      candled.version,
      "2026-11-17",
    );
    expect(again).toMatchObject({ fertility: 91.7, eggsIn: 538 });
    expect(await eggTraysInStock(owner.farmId)).toBe(10);
    // And sold after all.
    const sold = await recordCandling(
      owner,
      setting.id,
      { on: "2026-11-18", clear: 30, earlyDead: 0, clearsTo: "sold" },
      again.version,
      "2026-11-18",
    );
    expect(await eggTraysInStock(owner.farmId)).toBe(11);
    const resold = await recordCandling(owner, setting.id, { clear: 60, earlyDead: 0 }, sold.version, "2026-11-18");
    expect(resold.candling).toMatchObject({ on: "2026-11-18", clear: 60, clearsTo: "sold" });
    expect(await eggTraysInStock(owner.farmId)).toBe(12);

    expect(await refusal(recordCandling(owner, setting.id, { clear: 1 }, 0, "2026-11-18"))).toMatchObject({
      status: 409,
      code: "stale",
    });
    expect(
      await refusal(recordCandling(owner, setting.id, { clear: 1, on: "2026-11-11" }, resold.version, "2026-11-18")),
    ).toMatchObject({ status: 400, field: "on" });
    expect(await refusal(recordCandling(owner, "nope", {}, 0))).toMatchObject({ status: 404 });

    // Taken back, every egg movement of the setting goes.
    await deleteSetting(owner, setting.id);
    expect(await eggTraysInStock(owner.farmId)).toBe(30);
  });

  it("moves the eggs to a hatcher on day 18 with the late dead out", async () => {
    const { owner, setter, hatcher, setting } = await farm();
    const candled = await recordCandling(
      owner,
      setting.id,
      { on: "2026-11-17", clear: 48, earlyDead: 6, clearsTo: "discarded" },
      setting.version,
      "2026-11-17",
    );
    const moved = await recordTransfer(
      owner,
      setting.id,
      { on: "2026-11-28", lateDead: 9, hatcherId: hatcher.id },
      candled.version,
      "2026-11-28",
    );
    expect(moved).toMatchObject({
      eggsIn: 537,
      transfer: { on: "2026-11-28", lateDead: 9, hatcherId: hatcher.id, hatcherName: "Hatcher" },
    });
    expect(
      await refusal(recordTransfer(owner, setting.id, { hatcherId: setter.id }, moved.version, "2026-11-28")),
    ).toMatchObject({ status: 400, field: "hatcherId", message: "Choose an incubator in use that hatches." });
    expect(
      await refusal(recordTransfer(owner, setting.id, { lateDead: 600 }, moved.version, "2026-11-28")),
    ).toMatchObject({ field: "lateDead", message: "Only 546 eggs are still in." });
    // In the same machine: no hatcher.
    const stay = await recordTransfer(owner, setting.id, { lateDead: 0 }, moved.version, "2026-11-28");
    expect(stay.transfer).toMatchObject({ on: "2026-11-28", hatcherId: null, hatcherName: null });
    // A recount at candling can't take out more than went on to the hatcher.
    const late = await recordTransfer(owner, setting.id, { lateDead: 540 }, stay.version, "2026-11-28");
    expect(
      await refusal(
        recordCandling(owner, setting.id, { clear: 60, earlyDead: 6, clearsTo: "sold" }, late.version, "2026-11-28"),
      ),
    ).toMatchObject({ status: 409, code: "too_many" });
  });
});
