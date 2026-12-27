import { describe, expect, it, vi } from "vitest";

import { createLog, deleteLog, listLogs, logFilters, logTotals, pageLogs, updateLog } from "./service";
import { Types } from "mongoose";
import { createBatch } from "@/lib/batches/service";
import { createHouse } from "@/lib/houses/service";
import { BatchModel } from "@/models/batch";
import { DailyLogModel } from "@/models/daily-log";
import { actor as signedIn, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { sellBirds } from "@/test/sales";

setupTestDb();

const TODAY = "2026-11-26";
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string; details?: unknown }) => ({
      status: e.status,
      code: e.code,
      field: e.field,
      details: e.details,
    }),
  );

async function farm(delivered = 1000) {
  const actor = signedIn({ name: "Tunde", email: "t@f.com", role: "staff" });
  await seatActors();
  const owner = { ...actor, role: "owner" as const };
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  const { batch } = await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: "2026-11-02",
      breed: "Arbor Acres",
      delivered,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
    },
    {},
    TODAY,
  );
  const log = (over: Record<string, unknown> = {}) => ({
    batchId: batch.id,
    date: TODAY,
    deaths: 2,
    feedKg: 80,
    ...over,
  });
  return { actor, batch, log };
}

describe("a page of a batch's logs", () => {
  it("pages newest first with the total, and finds the log covering a day in the database", async () => {
    const { actor, batch, log } = await farm();
    for (const date of ["2026-11-21", "2026-11-22", "2026-11-23"]) await createLog(actor, log({ date }), {}, TODAY);
    // A week logged together, from the 14th to the 20th.
    await createLog(actor, log({ date: "2026-11-14", endDate: "2026-11-20", deaths: 9 }), {}, TODAY);
    const first = await pageLogs(actor.farmId, batch.id, {}, { page: 1, size: 2 });
    expect(first).toMatchObject({ total: 4, page: 1, size: 2 });
    expect(first.rows.map((l) => l.date)).toEqual(["2026-11-23", "2026-11-22"]);
    const second = await pageLogs(actor.farmId, batch.id, {}, { page: 2, size: 2 });
    expect(second.rows.map((l) => l.date)).toEqual(["2026-11-21", "2026-11-14"]);

    const day = (date: string) => pageLogs(actor.farmId, batch.id, { date }, { page: 1, size: 50 });
    expect((await day("2026-11-22")).rows.map((l) => l.date)).toEqual(["2026-11-22"]);
    expect(await day("2026-11-17")).toMatchObject({ total: 1, rows: [{ date: "2026-11-14", endDate: "2026-11-20" }] });
    expect(await day("2026-11-20")).toMatchObject({ total: 1 });
    expect(await day("2026-11-25")).toMatchObject({ total: 0, rows: [] });
    // Another farm's view, or a batch id that can't be, finds nothing.
    expect((await pageLogs(String(new Types.ObjectId()), batch.id, {}, { page: 1, size: 50 })).total).toBe(0);
    expect(await pageLogs(actor.farmId, "nope", {}, { page: 1, size: 50 })).toEqual({
      rows: [],
      total: 0,
      page: 1,
      size: 50,
    });
  });

  it("orders a batch's logs by day, deaths or feed, either way, ties kept in one order", async () => {
    const { actor, batch, log } = await farm();
    await createLog(actor, log({ date: "2026-11-21", deaths: 5, feedKg: 70 }), {}, TODAY);
    await createLog(actor, log({ date: "2026-11-22", deaths: 1, feedKg: 90 }), {}, TODAY);
    await createLog(actor, log({ date: "2026-11-23", deaths: 5, feedKg: 80 }), {}, TODAY);
    const days = async (sort: "date" | "deaths" | "feed", dir: 1 | -1, page = 1, size = 50) =>
      (await pageLogs(actor.farmId, batch.id, { sort: { sort, dir } }, { page, size })).rows.map((l) => l.date);
    expect(await days("date", 1)).toEqual(["2026-11-21", "2026-11-22", "2026-11-23"]);
    expect(await days("date", -1)).toEqual(["2026-11-23", "2026-11-22", "2026-11-21"]);
    // Equal deaths fall back to the day, the same way.
    expect(await days("deaths", 1)).toEqual(["2026-11-22", "2026-11-21", "2026-11-23"]);
    expect(await days("deaths", -1)).toEqual(["2026-11-23", "2026-11-21", "2026-11-22"]);
    expect(await days("feed", 1)).toEqual(["2026-11-21", "2026-11-23", "2026-11-22"]);
    expect(await days("feed", -1)).toEqual(["2026-11-22", "2026-11-23", "2026-11-21"]);
    // Across pages, nothing repeats or is skipped.
    expect([...(await days("deaths", -1, 1, 2)), ...(await days("deaths", -1, 2, 2))]).toEqual(
      await days("deaths", -1),
    );
  });

  it("reads a batch's filters and order from an address, refusing what can't be", () => {
    const read = (q: string) => logFilters(new URLSearchParams(q));
    expect(read("batchId=b1&date=2026-11-21&sort=feed&dir=desc")).toEqual({
      batchId: "b1",
      date: "2026-11-21",
      sort: { sort: "feed", dir: -1 },
    });
    expect(read("")).toEqual({ batchId: "", date: undefined, sort: undefined });
    expect(() => read("date=21/11/2026")).toThrow(expect.objectContaining({ status: 400, field: "date" }));
    expect(() => read("sort=sick")).toThrow(expect.objectContaining({ status: 400, field: "sort" }));
    expect(() => read("sort=date&dir=up")).toThrow(expect.objectContaining({ status: 400, field: "dir" }));
  });

  it("opens the first page of a batch's 10,000 logs in under a second", async () => {
    const { actor, batch } = await farm();
    const start = Date.parse("1990-01-01");
    await DailyLogModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => ({
        businessId: new Types.ObjectId(actor.businessId),
        farmId: new Types.ObjectId(actor.farmId),
        batchId: new Types.ObjectId(batch.id),
        date: new Date(start + i * 86_400_000).toISOString().slice(0, 10),
        endDate: null,
        deaths: i % 3,
        feedKg: 80,
        supplies: [],
        eggs: null,
        deletedAt: null,
      })),
    );
    await DailyLogModel.syncIndexes();
    const started = performance.now();
    const page = await pageLogs(actor.farmId, batch.id, {}, { page: 1, size: 50 });
    const day = await pageLogs(actor.farmId, batch.id, { date: "2000-06-01" }, { page: 1, size: 50 });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, size: 50 });
    expect(page.rows).toHaveLength(50);
    expect(day.rows.map((l) => l.date)).toEqual(["2000-06-01"]);
  }, 60_000);
});

describe("daily logs", () => {
  it("records a day with defaults, and lists newest first", async () => {
    const { actor, batch, log } = await farm();
    const first = await createLog(actor, log({ date: "2026-11-24" }), {}, TODAY);
    expect(first.log).toMatchObject({
      deaths: 2,
      culls: 0,
      sold: 0,
      feedKg: 80,
      waterLitres: null,
      avgWeightGrams: null,
    });
    await createLog(actor, log({ date: "2026-11-25", avgWeightGrams: 1100 }), {}, TODAY);
    expect((await listLogs(actor.farmId, batch.id)).map((l) => l.date)).toEqual(["2026-11-25", "2026-11-24"]);
    expect(await listLogs(actor.farmId, "nope")).toEqual([]);
  });

  it("counts sick birds without taking them off, and leaves birds sold to Sales", async () => {
    const { actor, batch, log } = await farm(100);
    // An old screen still sending "taken for sale": new logs don't take birds that way any more.
    const { log: first } = await createLog(actor, log({ deaths: 2, sick: 5, sold: 30 }), {}, TODAY);
    expect(first).toMatchObject({ deaths: 2, sick: 5, sold: 0, entry: "detailed" });
    const totals = (await logTotals(actor.farmId, [batch.id])).get(batch.id)!;
    expect([totals.deaths, totals.sick, totals.sold]).toEqual([2, 5, 0]);
    // Sick birds are among the 98 alive: no more than that.
    expect(await refusal(createLog(actor, log({ date: "2026-11-25", deaths: 0, sick: 99 }), {}, TODAY))).toMatchObject({
      status: 400,
      field: "sick",
    });
  });

  it("keeps the birds an older log took for sale when it's edited", async () => {
    const { actor, batch, log } = await farm(100);
    // Logged before Sales kept the birds sold.
    const old = await DailyLogModel.create({ farmId: actor.farmId, batchId: batch.id, date: "2026-11-20", sold: 90 });
    const [saved] = await listLogs(actor.farmId, batch.id);
    expect(saved.sold).toBe(90);
    // 10 birds left: an edit can't lose more than those, and the 90 stay sold.
    expect(
      await refusal(updateLog(actor, String(old._id), { ...log({ date: "2026-11-20" }), deaths: 11 }, 0, TODAY)),
    ).toMatchObject({ field: "deaths" });
    const edited = await updateLog(actor, String(old._id), { ...log({ date: "2026-11-20" }), deaths: 10 }, 0, TODAY);
    expect(edited).toMatchObject({ deaths: 10, sold: 90 });
  });

  it("refuses a second log for the same day, pointing at the first", async () => {
    const { actor, log } = await farm();
    const { log: first } = await createLog(actor, log(), {}, TODAY);
    expect(await refusal(createLog(actor, log({ deaths: 5 }), {}, TODAY))).toMatchObject({
      status: 409,
      code: "already_logged",
      field: "date",
      details: { id: first.id },
    });
  });

  it("tells a phone what's saved for that day, to show beside its own", async () => {
    const { actor, log } = await farm();
    const { log: first } = await createLog(actor, log({ deaths: 2, culls: 1 }), {}, TODAY);
    const refused = await refusal(createLog(actor, log({ deaths: 5 }), {}, TODAY));
    expect(refused?.details).toEqual({
      id: first.id,
      saved: {
        id: first.id,
        version: first.version,
        date: first.date,
        endDate: null,
        deaths: 2,
        sick: first.sick,
        culls: 1,
        cockDeaths: 0,
        feedKg: first.feedKg,
        eggs: null,
      },
    });
  });

  it("returns the saved log when a phone resends it, even twice at once", async () => {
    const { actor, log } = await farm();
    const requestId = "phone-0001-abcd";
    const [a, b] = await Promise.all([
      createLog(actor, log(), { requestId }, TODAY),
      createLog(actor, log(), { requestId }, TODAY),
    ]);
    expect(a.log.id).toBe(b.log.id);
    expect([a.created, b.created].sort()).toEqual([false, true]);
    expect(await DailyLogModel.countDocuments({ farmId: actor.farmId })).toBe(1);
  });

  it("returns the saved log when its resend arrives while the first copy is being saved", async () => {
    const { actor, log } = await farm();
    const requestId = "phone-0002-abcd";
    const { log: saved } = await createLog(actor, log(), { requestId }, TODAY);
    // The resend checked for its request id just before the first copy landed.
    vi.spyOn(DailyLogModel, "findOne").mockReturnValueOnce({ lean: async () => null } as never);
    expect(await createLog(actor, log(), { requestId }, TODAY)).toEqual({ log: saved, created: false });
  });

  it("won't remove more birds than are left, counting earlier days", async () => {
    const { actor, log } = await farm(10);
    await createLog(actor, log({ date: "2026-11-25", deaths: 6 }), {}, TODAY);
    expect(await refusal(createLog(actor, log({ deaths: 3, culls: 2 }), {}, TODAY))).toMatchObject({
      field: "deaths",
    });
    expect((await createLog(actor, log({ deaths: 3, culls: 1 }), {}, TODAY)).created).toBe(true);
  });

  it("refuses days before placement or in the future, and other farms' batches", async () => {
    const { actor, log } = await farm();
    expect(await refusal(createLog(actor, log({ date: "2026-11-01" }), {}, TODAY))).toMatchObject({ field: "date" });
    expect(await refusal(createLog(actor, log({ date: "2026-11-27" }), {}, TODAY))).toMatchObject({ field: "date" });
    const other = await farm();
    expect(await refusal(createLog(actor, other.log(), {}, TODAY))).toMatchObject({ field: "batchId" });
    expect(await refusal(createLog(actor, log({ batchId: "nope" }), {}, TODAY))).toMatchObject({ field: "batchId" });
  });

  it("locks logs on a closed batch", async () => {
    const { actor, batch, log } = await farm();
    const { log: saved } = await createLog(actor, log(), {}, TODAY);
    await BatchModel.updateOne({ _id: batch.id, farmId: actor.farmId }, { status: "closed", closedOn: TODAY });
    expect(await refusal(createLog(actor, log({ date: "2026-11-25" }), {}, TODAY))).toMatchObject({ code: "closed" });
    expect(await refusal(updateLog(actor, saved.id, log(), saved.version, TODAY))).toMatchObject({ code: "closed" });
    expect(await refusal(deleteLog(actor, saved.id))).toMatchObject({ code: "closed" });
  });

  it("edits a log (refusing stale forms and a clash with another day), and deletes it", async () => {
    const { actor, batch, log } = await farm();
    const { log: a } = await createLog(actor, log({ date: "2026-11-25" }), {}, TODAY);
    await createLog(actor, log(), {}, TODAY);
    const saved = await updateLog(actor, a.id, log({ date: "2026-11-25", deaths: 4 }), a.version, TODAY);
    expect(saved).toMatchObject({ deaths: 4, version: 1, batchId: batch.id });
    expect(await refusal(updateLog(actor, a.id, log({ date: "2026-11-25" }), a.version, TODAY))).toMatchObject({
      code: "stale",
    });
    expect(await refusal(updateLog(actor, a.id, log({ date: TODAY }), 1, TODAY))).toMatchObject({
      code: "already_logged",
    });
    // Its own deaths don't count against it when editing.
    expect((await updateLog(actor, a.id, log({ date: "2026-11-25", deaths: 4 }), 1, TODAY)).deaths).toBe(4);

    await deleteLog(actor, a.id);
    expect((await listLogs(actor.farmId, batch.id)).map((l) => l.date)).toEqual([TODAY]);
    // The day can be logged again once its log is deleted.
    expect((await createLog(actor, log({ date: "2026-11-25" }), {}, TODAY)).created).toBe(true);
    expect(await refusal(deleteLog(actor, a.id))).toMatchObject({ status: 404 });
    expect(await refusal(updateLog(actor, "nope", log(), 0, TODAY))).toMatchObject({ status: 404 });
  });

  it("totals each batch's logs, with the latest weighing", async () => {
    const { actor, batch, log } = await farm();
    await createLog(
      actor,
      log({ date: "2026-11-20", deaths: 3, culls: 1, feedKg: 50.5, avgWeightGrams: 900 }),
      {},
      TODAY,
    );
    await createLog(
      actor,
      log({ date: "2026-11-24", deaths: 2, sick: 4, feedKg: 60.2, avgWeightGrams: 1300 }),
      {},
      TODAY,
    );
    // Birds sold come from Sales, not the log.
    await sellBirds(actor.farmId, batch.id, 10, "2026-11-24");
    await createLog(actor, log({ date: "2026-11-25", deaths: 1, feedKg: 70 }), {}, TODAY);
    expect((await logTotals(actor.farmId, [batch.id])).get(batch.id)).toEqual({
      deaths: 6,
      sick: 4,
      culls: 1,
      sold: 10,
      cockDeaths: 0,
      feedKg: 180.7,
      days: 3,
      lastWeight: { date: "2026-11-24", grams: 1300 },
      eggs: { collected: 0, cracked: 0 },
    });
  });

  it("refuses a save that loses a race", async () => {
    const { actor, log } = await farm();
    const { log: a } = await createLog(actor, log(), {}, TODAY);
    const lost = Object.assign(new Error("No matching document"), { name: "VersionError" });
    const save = vi.spyOn(DailyLogModel.prototype, "save").mockRejectedValueOnce(lost);
    expect(await refusal(updateLog(actor, a.id, log({ deaths: 9 }), 0, TODAY))).toMatchObject({ code: "stale" });
    save.mockRejectedValueOnce(new Error("disk full"));
    await expect(updateLog(actor, a.id, log({ deaths: 9 }), 0, TODAY)).rejects.toThrow("disk full");
  });
});

describe("egg logs", () => {
  async function layerFarm() {
    const f = await farm();
    const owner = { ...f.actor, role: "owner" as const };
    const house = await createHouse(owner, { name: "Layer house", capacity: 5000 });
    const { batch } = await createBatch(
      owner,
      {
        type: "layer",
        houseId: house.id,
        placedOn: "2026-06-01",
        breed: "Isa Brown",
        delivered: 1000,
        pricePerChickKobo: 70_000,
        pointOfLayAgeDays: 126,
        layWeeks: 52,
      },
      { confirm: true },
      TODAY,
    );
    return { ...f, hens: batch };
  }

  it("logs eggs and the day's numbers together, and adds them up (the plan's check)", async () => {
    const { actor, hens, log } = await layerFarm();
    const day = await createLog(
      actor,
      log({
        batchId: hens.id,
        date: "2026-11-24",
        eggs: { collected: 870, cracked: 12, sizes: { small: 50, medium: 300, large: 400, jumbo: "" } },
      }),
      {},
      TODAY,
    );
    expect(day.log).toMatchObject({
      deaths: 2,
      feedKg: 80,
      eggs: { collected: 870, cracked: 12, sizes: { small: 50, medium: 300, large: 400, jumbo: 0 } },
    });
    // Counted but not graded; nothing counted is no eggs.
    await createLog(
      actor,
      log({ batchId: hens.id, date: "2026-11-25", eggs: { collected: 900, cracked: "", sizes: {} } }),
      {},
      TODAY,
    );
    const none = await createLog(actor, log({ batchId: hens.id, date: "2026-11-26", eggs: "" }), {}, TODAY);
    expect(none.log.eggs).toBeNull();
    expect((await listLogs(actor.farmId, hens.id)).find((l) => l.date === "2026-11-25")?.eggs).toEqual({
      collected: 900,
      cracked: 0,
      sizes: null,
    });
    expect((await logTotals(actor.farmId, [hens.id])).get(hens.id)?.eggs).toEqual({ collected: 1770, cracked: 12 });
    // An edit changes the day's eggs.
    const edited = await updateLog(
      actor,
      day.log.id,
      { ...day.log, eggs: { collected: 880, cracked: 10, sizes: null } },
      day.log.version,
      TODAY,
    );
    expect(edited.eggs).toEqual({ collected: 880, cracked: 10, sizes: null });
  });

  it("refuses eggs on broilers, more cracked than collected, and sizes beyond the good eggs", async () => {
    const { actor, batch, hens, log } = await layerFarm();
    const refused = (l: Record<string, unknown>) => refusal(createLog(actor, l, {}, TODAY));
    expect(await refused(log({ eggs: { collected: 10, cracked: 0 } }))).toMatchObject({ field: "eggs" });
    expect(batch.type).toBe("broiler");
    for (const eggs of [
      { collected: -1, cracked: 0 },
      { collected: 10, cracked: 11 },
      { collected: 10, cracked: 2, sizes: { small: 5, medium: 5, large: 0, jumbo: 0 } },
      { collected: 10, cracked: 0, sizes: { small: 1.5, medium: 0, large: 0, jumbo: 0 } },
      "lots",
    ])
      expect(await refused(log({ batchId: hens.id, eggs }))).toMatchObject({ status: 400, field: "eggs" });
  });
});
