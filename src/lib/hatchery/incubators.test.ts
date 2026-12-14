import { describe, expect, it } from "vitest";

import { eggDays, hatchDayOf, INCUBATION_DAYS, TRANSFER_DAY, validateIncubator } from "./rules";
import {
  createIncubator,
  deleteIncubator,
  hatcheryCosts,
  listIncubators,
  shareByEggDays,
  updateIncubator,
} from "./service";
import { createAsset } from "@/lib/assets/service";
import { createExpense, getExpense, updateExpense } from "@/lib/expenses/service";
import { monthOverhead } from "@/lib/finance/overhead";
import { actor, seatActors } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-12-05";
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

/** An owner on a farm of their own, seated. */
async function owner() {
  const a = actor({ email: "a@f.com" });
  await seatActors();
  return a;
}

describe("incubator rules", () => {
  it("needs a name, the eggs it holds, what it does and whether it's in use", () => {
    const ok = { name: "Incubator 1", capacity: 1056, role: "both", assetId: null, status: "active", notes: "" };
    expect(validateIncubator(ok)).toEqual({});
    expect(validateIncubator({ ...ok, name: "  " }).name).toBe("Give it a name, like Incubator 1.");
    expect(validateIncubator({ ...ok, name: "x".repeat(41) }).name).toBe("Use at most 40 characters.");
    expect(validateIncubator({ ...ok, capacity: 0 }).capacity).toBe("Enter how many eggs it holds, as a whole number.");
    expect(validateIncubator({ ...ok, capacity: 2_000_000 }).capacity).toBe("Use at most 1,000,000 eggs.");
    expect(validateIncubator({ ...ok, role: "oven" }).role).toBe("Choose what it does.");
    expect(validateIncubator({ ...ok, assetId: "nope" }).assetId).toBe("Choose the equipment again.");
    expect(validateIncubator({ ...ok, status: "lost" }).status).toBe("Choose in use or retired.");
    expect(validateIncubator({ ...ok, notes: 1 }).notes).toBe("Enter text.");
    expect(validateIncubator({ ...ok, notes: "x".repeat(501) }).notes).toBe("Use at most 500 characters.");
  });

  it("hatches 21 days after setting, and counts egg-days while the eggs are in", () => {
    expect([INCUBATION_DAYS, TRANSFER_DAY]).toEqual([21, 18]);
    expect(hatchDayOf("2026-11-10")).toBe("2026-12-01");
    // In from the 10th until hatch on 1 December: 21 days, 20 of them in November.
    const spell = { eggs: 1000, setOn: "2026-11-10", outOn: null };
    expect(eggDays(spell, "2026-11-01", "2026-11-30")).toBe(21_000);
    expect(eggDays(spell, "2026-12-01", "2026-12-31")).toBe(0);
    // Taken out early (all clear at candling): only the days they were in.
    expect(eggDays({ ...spell, outOn: "2026-11-15" }, "2026-11-01", "2026-11-30")).toBe(5_000);
    expect(eggDays(spell, "2026-10-01", "2026-10-31")).toBe(0);
  });

  it("shares ₦80,000 of diesel ₦20,000 and ₦60,000 between settings of 1,000 and 3,000 eggs", () => {
    const shares = shareByEggDays(
      8_000_000,
      "2026-11",
      new Map([
        ["a", { eggs: 1000, setOn: "2026-11-05", outOn: null }],
        ["b", { eggs: 3000, setOn: "2026-11-05", outOn: null }],
      ]),
    );
    expect(Object.fromEntries(shares)).toEqual({ a: 2_000_000, b: 6_000_000 });
    // Nothing set: nobody's share.
    expect(Object.fromEntries(shareByEggDays(8_000_000, "2026-11", new Map()))).toEqual({});
  });
});

describe("incubators", () => {
  it("adds, lists, edits and deletes incubators; names are unique however they're typed", async () => {
    const actor = await owner();
    const asset = await createAsset(
      actor,
      {
        name: "Brinsea 1056",
        kind: "incubator",
        costKobo: 120_000_000,
        salvageKobo: 0,
        purchasedOn: "2026-06-01",
        usefulLifeMonths: 60,
        notes: "",
      },
      TODAY,
    );
    const one = await createIncubator(actor, { name: " Incubator  1 ", capacity: 1056, assetId: asset.id });
    expect(one).toMatchObject({ name: "Incubator 1", role: "both", status: "active", assetName: "Brinsea 1056" });
    const two = await createIncubator(actor, { name: "Hatcher", capacity: 500, role: "hatcher" });
    expect(await refusal(createIncubator(actor, { name: "incubator 1", capacity: 10 }))).toMatchObject({
      status: 409,
      code: "duplicate_name",
      field: "name",
    });
    expect(await refusal(createIncubator(actor, { name: "X", capacity: 10, assetId: String(oid()) }))).toMatchObject({
      status: 400,
      field: "assetId",
    });
    expect(await refusal(createIncubator(actor, { name: "", capacity: 10 }))).toMatchObject({ field: "name" });
    expect((await listIncubators(actor.farmId)).map((i) => i.name)).toEqual(["Hatcher", "Incubator 1"]);

    const retired = await updateIncubator(actor, two.id, { ...two, status: "retired", notes: " old " }, two.version);
    expect(retired).toMatchObject({ status: "retired", notes: "old", assetName: null });
    // In use first.
    expect((await listIncubators(actor.farmId)).map((i) => i.name)).toEqual(["Incubator 1", "Hatcher"]);
    expect(await refusal(updateIncubator(actor, two.id, { ...two }, two.version))).toMatchObject({
      status: 409,
      code: "stale",
    });
    expect(
      await refusal(updateIncubator(actor, two.id, { ...two, name: "Incubator 1" }, retired.version)),
    ).toMatchObject({ code: "duplicate_name" });
    expect(await refusal(updateIncubator(actor, "nope", { ...two }, 0))).toMatchObject({ status: 404 });

    await deleteIncubator(actor, one.id);
    expect((await listIncubators(actor.farmId)).map((i) => i.name)).toEqual(["Hatcher"]);
    expect(await refusal(deleteIncubator(actor, one.id))).toMatchObject({ status: 404 });
    // Another farm's incubators are out of reach.
    expect(await refusal(deleteIncubator(await owner(), two.id))).toMatchObject({ status: 404 });
  });
});

describe("running the hatchery", () => {
  it("costs what's charged to it and its incubators' depreciation, and neither goes on the flocks", async () => {
    const actor = await owner();
    const spend = (over: Record<string, unknown>) =>
      createExpense(actor, { payeeName: "", method: "cash", ...over }, {}, TODAY);
    const { expense: diesel } = await spend({
      date: "2026-11-10",
      category: "fuel",
      description: "Diesel for the incubators",
      amountKobo: 8_000_000,
      hatchery: true,
    });
    expect(diesel.hatchery).toBe(true);
    await spend({ date: "2026-11-12", category: "rent", description: "Rent", amountKobo: 10_000_000 });
    // A month away.
    await spend({ date: "2026-10-30", category: "fuel", description: "Diesel", amountKobo: 1_000_000, hatchery: true });
    await createAsset(
      actor,
      {
        name: "Incubator",
        kind: "incubator",
        costKobo: 6_000_000,
        salvageKobo: 0,
        purchasedOn: "2026-06-01",
        usefulLifeMonths: 60,
        notes: "",
      },
      TODAY,
    );
    await createAsset(
      actor,
      {
        name: "Generator",
        kind: "generator",
        costKobo: 1_200_000,
        salvageKobo: 0,
        purchasedOn: "2026-06-01",
        usefulLifeMonths: 12,
        notes: "",
      },
      TODAY,
    );
    expect(await hatcheryCosts(actor.farmId, "2026-11")).toEqual({
      month: "2026-11",
      expensesKobo: 8_000_000,
      depreciationKobo: 100_000,
      totalKobo: 8_100_000,
    });
    // The farm's shared costs keep the rent and the generator, not the hatchery's.
    expect(await monthOverhead(actor.farmId, "2026-11", TODAY)).toMatchObject({
      expensesKobo: 10_000_000,
      depreciationKobo: 100_000,
    });

    // Moved to the whole farm, it's the flocks' again; charged to a batch, never the hatchery's.
    const moved = await updateExpense(actor, diesel.id, { hatchery: false }, diesel.version);
    expect(moved.hatchery).toBe(false);
    expect((await hatcheryCosts(actor.farmId, "2026-11")).expensesKobo).toBe(0);
    expect((await getExpense(actor.farmId, diesel.id))?.hatchery).toBe(false);
  });
});
