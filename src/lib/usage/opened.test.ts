import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { forgetOpened, noteOpened } from "./opened";
import { ActivityDayModel } from "@/models/activity-day";
import { setupTestDb } from "@/test/db";

setupTestDb();
beforeEach(() => forgetOpened());

/** 10:00 on 23 December 2026, Lagos. */
const NOW = new Date("2026-12-23T10:00:00+01:00");
const all = () => ActivityDayModel.find().setOptions({ allBusinesses: true }).sort({ day: 1 }).lean();
const someone = (fields: Record<string, unknown> = {}) => ({
  accountId: String(new Types.ObjectId()),
  businessId: String(new Types.ObjectId()),
  role: "owner",
  ...fields,
});

describe("noting the days someone opens Fowlex", () => {
  it("writes one row per business, account and Lagos day, once a day, and nothing else", async () => {
    const ada = someone();
    await noteOpened(ada, NOW);
    // The rest of the day costs nothing: not even a write.
    expect(noteOpened(ada, new Date("2026-12-23T22:30:00+01:00"))).toBeNull();
    // 23:30 UTC is the next day in Lagos.
    await noteOpened(ada, new Date("2026-12-23T23:30:00Z"));
    // In another business, it's that business's day.
    await noteOpened({ ...ada, businessId: String(new Types.ObjectId()) }, NOW);

    const rows = await all();
    expect(rows.map((r) => r.day)).toEqual(["2026-12-23", "2026-12-23", "2026-12-24"]);
    expect(rows.filter((r) => String(r.businessId) === ada.businessId)).toHaveLength(2);
    expect(Object.keys(rows[0]).sort()).toEqual(["_id", "accountId", "at", "businessId", "day"]);
  });

  it("writes the day once even when another server already wrote it", async () => {
    const ada = someone();
    await noteOpened(ada, NOW);
    forgetOpened();
    await noteOpened(ada, new Date("2026-12-23T15:00:00+01:00"));
    const rows = await all();
    expect(rows).toHaveLength(1);
    // The day's first moment is kept.
    expect(rows[0].at).toEqual(NOW);
  });

  it("never notes Fowlex's support visits, customers, or ids that aren't", () => {
    expect(noteOpened(someone({ visit: { id: "v1" } }), NOW)).toBeNull();
    expect(noteOpened(someone({ role: "customer" }), NOW)).toBeNull();
    expect(noteOpened(someone({ accountId: "nope" }), NOW)).toBeNull();
  });

  it("never throws: a failed write is logged, and tried again on the next request", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const ada = someone();
    vi.spyOn(ActivityDayModel, "updateOne").mockImplementationOnce(() => {
      throw new Error("down");
    });
    await expect(noteOpened(ada, NOW)).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
    await noteOpened(ada, NOW);
    expect(await all()).toHaveLength(1);
  });

  it("starts its memory again past twenty thousand people, writing nothing twice", async () => {
    const ada = someone();
    await noteOpened(ada, NOW);
    const many = Array.from({ length: 20_000 }, () => someone());
    const spy = vi.spyOn(ActivityDayModel, "updateOne").mockResolvedValue({} as never);
    for (const who of many) await noteOpened(who, NOW);
    // Forgotten when the memory filled, so Ada's day is upserted again: still one row.
    spy.mockRestore();
    const again = noteOpened(ada, NOW);
    expect(again).not.toBeNull();
    await again;
    expect(await all()).toHaveLength(1);
  });
});
