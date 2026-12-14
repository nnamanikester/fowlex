import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hatcheryAnalytics } from "./analytics";
import { sendHatcheryReminders } from "./reminders";
import { breederStandard, hatcheryEvents } from "./rules";
import { createIncubator } from "./service";
import { createSetting, recordCandling, recordHatch } from "./settings";
import { GET as cron } from "@/app/api/cron/hatchery/route";
import { periodRange } from "@/lib/analytics/period";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { outbox } from "@/lib/email";
import { createHouse } from "@/lib/houses/service";
import { createLog } from "@/lib/logs/service";
import { createFarm } from "@/lib/businesses/service";
import { makeFarm } from "@/test/farm";
import { SalesOrderModel } from "@/models/sales-order";
import { makeMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();
beforeEach(() => outbox().splice(0));
afterEach(() => vi.unstubAllEnvs());

const TODAY = "2026-12-09";

/**
 * A breeder flock placed in April (33 weeks old in November). S-2026-01: 600 eggs set on
 * 10 November, 48 clears, 497 hatched on 1 December into stock. S-2026-02: 300 eggs set on
 * 3 December, still in.
 */
async function farm() {
  const f = await makeFarm({ name: "Fowlex Farms" });
  const farmId = String(f._id);
  const owner = await makeMember({ farmId, email: "ada@fowlex.com", name: "Ada", role: "owner" });
  await makeMember({ farmId, email: "kemi@fowlex.com", name: "Kemi", role: "staff" });
  await makeMember({ farmId, email: "sola@fowlex.com", name: "Sola", role: "sales" });
  await makeMember({ farmId, email: "gone@fowlex.com", name: "Gone", role: "staff", status: "disabled" });
  // Staff on the business's other farm only aren't told about this farm's eggs.
  const south = await createFarm(f.businessId, { name: "South site" });
  await makeMember({ farmId: south._id, email: "bisi@fowlex.com", name: "Bisi", role: "staff" });
  const actor: CurrentUser = {
    id: String(owner._id),
    accountId: String(owner.accountId),
    access: { allFarms: true, farmIds: [] },
    farmId,
    businessId: String(f.businessId),
    name: "Ada",
    email: owner.email,
    role: "owner",
  };
  const house = await createHouse(actor, { name: "Breeders", capacity: 5000 });
  const { batch: flock } = await createBatch(
    actor,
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
    "2026-11-01",
  );
  for (const date of ["2026-11-09", "2026-12-02"])
    await createLog(
      actor,
      { batchId: flock.id, date, feedKg: 110, eggs: { collected: 900, cracked: 0 } },
      {},
      "2026-12-02",
    );
  await SalesOrderModel.collection.insertOne({
    businessId: new Types.ObjectId(actor.businessId),
    customerId: new Types.ObjectId(),
    number: "SO-1",
    deliveryDate: "2026-11-01",
    deliveredOn: "2026-11-01",
    status: "delivered",
    lines: [],
    eggLines: [{ trays: 10, priceKobo: 300_000 }],
    deliveryKobo: 0,
    totalKobo: 3_000_000,
    deletedAt: null,
  });
  const incubator = await createIncubator(actor, { name: "Incubator 1", capacity: 2000 });
  const first = await createSetting(
    actor,
    { flockId: flock.id, incubatorId: incubator.id, collectedOn: "2026-11-09", eggs: 600 },
    "2026-11-10",
  );
  const candled = await recordCandling(
    actor,
    first.id,
    { on: "2026-11-17", clear: 48, earlyDead: 0, clearsTo: "discarded" },
    first.version,
    "2026-11-17",
  );
  await recordHatch(
    actor,
    first.id,
    { on: "2026-12-01", hatched: 497, culls: 0, deadInShell: 55, to: "stock" },
    candled.version,
    {},
    "2026-12-01",
  );
  const second = await createSetting(
    actor,
    { flockId: flock.id, incubatorId: incubator.id, collectedOn: "2026-12-02", eggs: 300 },
    "2026-12-03",
  );
  return { actor, farmId, first, second };
}

describe("hatchery calendar rules", () => {
  it("lists the work still to do, soonest first, and skips what's done or hatched", () => {
    const base = { status: "incubating" as const, eggsIn: 600, incubatorName: "Incubator 1" };
    const events = hatcheryEvents(
      [
        { ...base, id: "a", number: "S-1", setOn: "2026-12-01", hatchOn: "2026-12-22", candling: null, transfer: null },
        { ...base, id: "b", number: "S-2", setOn: "2026-11-24", hatchOn: "2026-12-15", candling: {}, transfer: null },
        { ...base, id: "c", number: "S-3", setOn: "2026-11-01", hatchOn: "2026-11-22", candling: {}, transfer: {} },
        {
          ...base,
          id: "d",
          number: "S-4",
          setOn: "2026-12-01",
          hatchOn: "2026-12-22",
          candling: null,
          transfer: null,
          status: "hatched",
        },
      ],
      "2026-12-01",
      "2026-12-31",
    );
    expect(events.map((e) => `${e.date} ${e.task} ${e.number}`)).toEqual([
      "2026-12-08 candle S-1",
      "2026-12-12 transfer S-2",
      "2026-12-15 hatch S-2",
      "2026-12-19 transfer S-1",
      "2026-12-22 hatch S-1",
    ]);
  });

  it("reads the breeder standard by flock age, between and beyond its points", () => {
    expect(breederStandard(20)).toEqual({ fertility: 85, ofFertile: 82 });
    expect(breederStandard(28)).toEqual({ fertility: 94, ofFertile: 90 });
    expect(breederStandard(40)).toEqual({ fertility: 94.5, ofFertile: 89.5 });
    expect(breederStandard(90)).toEqual({ fertility: 80, ofFertile: 75 });
  });
});

describe("hatchery analytics", () => {
  it("counts eggs set and chicks hatched against the month before, with rates, cost and what's coming", async () => {
    const { farmId, first, second } = await farm();
    const data = await hatcheryAnalytics(farmId, periodRange("month", TODAY), TODAY);
    expect(data).toMatchObject({
      eggsSet: 300,
      // Last month to the same day: 1 to 9 November, before November's setting.
      previousEggsSet: 0,
      chicks: 497,
      previousChicks: 0,
      ofSet: 82.8,
      previousOfSet: null,
      ofFertile: 90,
      fertility: null,
      costPerChickKobo: 12_072,
      previousCostPerChickKobo: null,
    });
    expect(data.months).toEqual([{ month: "2026-12", chicks: 497, costPerChickKobo: 12_072 }]);
    // Nothing candled from December's settings yet.
    expect(data.byAge).toEqual([]);
    expect(data.events.map((e) => `${e.date} ${e.task} ${e.number}`)).toEqual([
      `2026-12-10 candle ${second.number}`,
      `2026-12-21 transfer ${second.number}`,
      `2026-12-24 hatch ${second.number}`,
    ]);

    // Over three months: November's setting against the standard for a 31-week flock.
    const quarter = await hatcheryAnalytics(farmId, periodRange("3m", TODAY), TODAY);
    expect(quarter.fertility).toBe(92);
    expect(quarter.byAge).toEqual([
      {
        settingId: first.id,
        number: first.number,
        flockCode: first.flockCode,
        weeks: 31,
        fertility: 92,
        ofFertile: 90,
        standardFertility: 94.9,
        standardOfFertile: 90.4,
      },
    ]);
  });
});

describe("hatchery reminders", () => {
  it("tells everyone who keeps the log, the day before, once", async () => {
    const { second } = await farm();
    // The day before candling (day 7 is 10 December).
    expect(await sendHatcheryReminders("https://app.fowlex.com", TODAY)).toBe(2);
    expect(
      outbox()
        .map((m) => m.to)
        .sort(),
    ).toEqual(["ada@fowlex.com", "kemi@fowlex.com"]);
    expect(outbox()[0].subject).toBe(`Tomorrow: candle ${second.number}`);
    expect(outbox()[0].text).toContain("300 eggs in Incubator 1");
    expect(outbox()[0].text).toContain("https://app.fowlex.com/hatchery");
    // Not again.
    expect(await sendHatcheryReminders("https://app.fowlex.com", TODAY)).toBe(0);
    // Nothing due the day after.
    expect(await sendHatcheryReminders("https://app.fowlex.com", "2026-12-10")).toBe(0);
    // The move and the hatch day each get theirs.
    expect(await sendHatcheryReminders("https://app.fowlex.com", "2026-12-20")).toBe(2);
    expect(outbox().at(-1)!.subject).toBe(`Tomorrow: move to the hatcher ${second.number}`);
  });

  it("only runs for Vercel's cron, with the secret", async () => {
    const call = (auth?: string) =>
      cron(new Request("https://app.fowlex.com/api/cron/hatchery", { headers: auth ? { authorization: auth } : {} }));
    vi.stubEnv("CRON_SECRET", "s3cret");
    expect((await call()).status).toBe(401);
    const res = await call("Bearer s3cret");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 0 });
  });
});
