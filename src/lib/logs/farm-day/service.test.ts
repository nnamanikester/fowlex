import { describe, expect, it } from "vitest";

import { farmDayOn, saveFarmDay } from ".";
import { cleanFarmDay } from "./rules";
import { createLog } from "../service";
import { createBatch } from "@/lib/batches/service";
import { createHouse } from "@/lib/houses/service";
import { DailyLogModel } from "@/models/daily-log";
import { FarmDayModel } from "@/models/farm-day";
import { actor as signedIn, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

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

/** A farm with `count` growing batches, one a house, 1,000 birds each. */
async function farm(count: number) {
  const actor = signedIn({ name: "Tunde", email: "t@f.com", role: "staff" });
  await seatActors();
  const owner = { ...actor, role: "owner" as const };
  const batches = [];
  for (let i = 1; i <= count; i++) {
    const house = await createHouse(owner, { name: `House ${i}`, capacity: 5000 });
    const { batch } = await createBatch(
      owner,
      {
        houseId: house.id,
        placedOn: "2026-11-02",
        breed: "Arbor Acres",
        delivered: 1000,
        pricePerChickKobo: 85_000,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
      },
      {},
      TODAY,
    );
    batches.push(batch);
  }
  return { actor, batches };
}

describe("the farm's day", () => {
  it("with 10 batches, saves a day for each in one go; sent twice it saves once; opened again it's as saved", async () => {
    const { actor, batches } = await farm(10);
    const b4 = batches[3];
    const body = { date: TODAY, batches: [{ batchId: b4.id, deaths: 3, notes: "Two looked droopy" }] };

    const first = await saveFarmDay(actor, body, { requestId: "farm-day-0001" }, TODAY);
    expect(first.created).toBe(true);
    expect(first.day.logs).toHaveLength(10);
    const logs = await DailyLogModel.find({ farmId: actor.farmId, date: TODAY }).lean();
    expect(logs).toHaveLength(10);
    expect(logs.every((l) => String(l.farmDayId) === first.day.id && l.entry === "farm")).toBe(true);
    // B-04 lost 3; the other 9 had a fine day.
    const deaths = new Map(logs.map((l) => [String(l.batchId), l.deaths]));
    expect(deaths.get(b4.id)).toBe(3);
    expect([...deaths.values()].reduce((a, b) => a + b, 0)).toBe(3);
    expect(logs.find((l) => String(l.batchId) === b4.id)?.notes).toBe("Two looked droopy");

    // The outbox sends it again: the same day comes back, nothing new is saved.
    const again = await saveFarmDay(actor, body, { requestId: "farm-day-0001" }, TODAY);
    expect(again).toMatchObject({ created: false, day: { id: first.day.id } });
    expect(await DailyLogModel.countDocuments({ farmId: actor.farmId })).toBe(10);
    expect(await FarmDayModel.countDocuments({ farmId: actor.farmId })).toBe(1);

    const opened = await farmDayOn(actor.farmId, TODAY);
    expect(opened).toMatchObject({
      id: first.day.id,
      version: 0,
      date: TODAY,
      answers: { date: TODAY, batches: [{ batchId: b4.id, deaths: 3, culls: 0, notes: "Two looked droopy" }] },
      kept: [],
    });
    expect(await farmDayOn(actor.farmId, "2026-11-25")).toBeNull();
  });

  it("is one a farm a day: logged again without opening it is refused; opened, it changes", async () => {
    const { actor, batches } = await farm(2);
    const [a, b] = batches;
    const { day } = await saveFarmDay(actor, { date: TODAY, batches: [{ batchId: a.id, deaths: 2 }] }, {}, TODAY);

    expect(
      await refusal(saveFarmDay(actor, { date: TODAY, batches: [] }, { requestId: "other-phone-01" }, TODAY)),
    ).toMatchObject({ status: 409, code: "day_logged" });

    // Opened again: A was fine after all, B lost one.
    const changed = await saveFarmDay(
      actor,
      { date: TODAY, batches: [{ batchId: b.id, deaths: 1 }] },
      { version: day.version },
      TODAY,
    );
    expect(changed.created).toBe(false);
    expect(changed.day.version).toBe(1);
    const logs = await DailyLogModel.find({ farmId: actor.farmId }).lean();
    expect(logs).toHaveLength(2);
    expect(logs.find((l) => String(l.batchId) === a.id)?.deaths).toBe(0);
    expect(logs.find((l) => String(l.batchId) === b.id)?.deaths).toBe(1);

    // From the version before: someone changed it since.
    expect(await refusal(saveFarmDay(actor, { date: TODAY, batches: [] }, { version: 0 }, TODAY))).toMatchObject({
      status: 409,
      code: "stale",
    });
    // A version for a day nobody logged.
    expect(await refusal(saveFarmDay(actor, { date: "2026-11-20", batches: [] }, { version: 0 }, TODAY))).toMatchObject(
      { status: 404 },
    );
  });

  it("keeps a batch logged on its own that day, and shows it", async () => {
    const { actor, batches } = await farm(3);
    const [a, b] = batches;
    const alone = await createLog(actor, { batchId: a.id, date: TODAY, deaths: 4, feedKg: 0 }, {}, TODAY);
    const { day } = await saveFarmDay(actor, { date: TODAY, batches: [{ batchId: a.id, deaths: 9 }] }, {}, TODAY);
    expect(day.logs.map((l) => l.batchId).sort()).toEqual([b.id, batches[2].id].sort());
    expect(day.kept).toEqual([{ batchId: a.id, code: a.code, logId: alone.log.id, deaths: 4, culls: 0 }]);
    // Its own log is as it was.
    expect((await DailyLogModel.findById(alone.log.id).lean())?.deaths).toBe(4);
  });

  it("checks every batch before saving any: one mistake saves nothing, and names the batch", async () => {
    const { actor, batches } = await farm(3);
    const wrong = await refusal(
      saveFarmDay(
        actor,
        {
          date: TODAY,
          batches: [
            { batchId: batches[0].id, deaths: 1 },
            { batchId: batches[1].id, deaths: 5000 },
          ],
        },
        {},
        TODAY,
      ),
    );
    expect(wrong).toMatchObject({ status: 400, code: "invalid_log", field: `${batches[1].id}.deaths` });
    expect(wrong?.message).toMatch(new RegExp(`^${batches[1].code}: Only 1,000 birds were left`));
    expect(await DailyLogModel.countDocuments({ farmId: actor.farmId })).toBe(0);
    expect(await FarmDayModel.countDocuments({ farmId: actor.farmId })).toBe(0);

    expect(await refusal(saveFarmDay(actor, { date: "2026-11-27", batches: [] }, {}, TODAY))).toMatchObject({
      status: 400,
      field: "date",
    });
    expect(await refusal(saveFarmDay(actor, { date: "yesterday", batches: [] }, {}, TODAY))).toMatchObject({
      status: 400,
      field: "date",
    });
    await expect(farmDayOn(actor.farmId, "nope")).rejects.toMatchObject({ status: 400 });
  });

  it("logs only batches with birds that day, and reopened, its own deaths don't count against the birds", async () => {
    const { actor, batches } = await farm(2);
    const [a] = batches;
    // Every bird in A gone by the 25th: it isn't asked about after.
    await saveFarmDay(actor, { date: "2026-11-25", batches: [{ batchId: a.id, deaths: 1000 }] }, {}, TODAY);
    const { day } = await saveFarmDay(actor, { date: TODAY, batches: [] }, {}, TODAY);
    expect(day.logs.map((l) => l.batchId)).toEqual([batches[1].id]);
    // The 25th opened again: its own 1,000 don't stop it saying 1,000.
    const opened = (await farmDayOn(actor.farmId, "2026-11-25"))!;
    const changed = await saveFarmDay(
      actor,
      { date: "2026-11-25", batches: [{ batchId: a.id, deaths: 999, culls: 1 }] },
      { version: opened.version },
      TODAY,
    );
    expect(changed.day.logs).toHaveLength(2);
  });
});

describe("the farm's day's answers", () => {
  it("are shaped: empty counts 0, a batch named twice once, the rest left out", () => {
    expect(
      cleanFarmDay({
        date: TODAY,
        batches: [
          { batchId: "a", deaths: "", culls: 2, notes: "  ok  " },
          null,
          { deaths: 3 },
          { batchId: "a", deaths: 1, eggs: { collected: 300, cracked: "" } },
        ],
      }),
    ).toEqual({
      date: TODAY,
      batches: [
        {
          batchId: "a",
          deaths: 1,
          culls: 0,
          cockDeaths: 0,
          signs: [],
          notes: "",
          photo: null,
          eggs: { collected: 300, cracked: 0 },
          avgWeightGrams: null,
        },
      ],
      medicine: [],
      finished: [],
    });
    expect(cleanFarmDay({ date: 4, batches: "no" })).toEqual({ date: "", batches: [], medicine: [], finished: [] });
  });
});
