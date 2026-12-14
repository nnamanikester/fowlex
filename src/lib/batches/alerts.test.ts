import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { batchAlerts } from "./alerts";
import { HealthEventModel } from "@/models/health-event";
import { actor, seatActors } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-12-03";
type Open = Parameters<typeof batchAlerts>[1][number];
const batch = (over: Partial<Open>): Open => ({
  id: String(new Types.ObjectId()),
  code: "B-2026-01",
  phase: "active",
  status: "active",
  breed: "Ross 308",
  placedOn: "2026-11-26",
  ageAtPlacementDays: 0,
  breeder: false,
  liveBirds: 1000,
  liveCocks: 0,
  ...over,
});

/** The batch pages' warnings, gathered for the overview and the batches page. */
describe("batch alerts", () => {
  it("lists overdue and due vaccines, drug withdrawals and breeders short of cocks, most urgent first", async () => {
    const { farmId } = actor();
    await seatActors();
    // Day 7 today: the first Newcastle dose is due.
    const young = batch({ code: "B-2026-03", placedOn: "2026-11-26" });
    // Day 20: the first doses are late, unless given; the booster is due.
    const older = batch({ code: "B-2026-02", placedOn: "2026-11-13" });
    // A breeder flock down to 1 cock to 20 hens, and one with no cocks at all.
    const breeders = batch({
      code: "B-2026-01",
      breed: "Isa Brown",
      placedOn: "2026-05-01",
      ageAtPlacementDays: 120,
      breeder: true,
      liveCocks: 50,
    });
    const bare = batch({ code: "B-2026-04", placedOn: "2026-05-01", ageAtPlacementDays: 120, breeder: true });
    // Nothing for batches not on the farm.
    const planned = batch({ code: "B-2026-05", phase: "planned", placedOn: "2026-12-10" });
    const closed = batch({ code: "B-2025-09", phase: "closed", status: "closed", placedOn: "2026-10-01" });
    const base = { farmId, createdBy: oid(), kind: "vaccination", product: "x", method: "Eye drop" };
    await HealthEventModel.insertMany([
      { ...base, batchId: older.id, date: "2026-11-20", scheduleKey: "nd-1" },
      // A treatment 2 days ago with 5 days' withdrawal: nothing sold for meat until after 6 Dec.
      { ...base, batchId: young.id, kind: "medication", date: "2026-12-01", withdrawalDays: 5 },
      // An old withdrawal, long over.
      { ...base, batchId: older.id, kind: "medication", date: "2026-11-14", withdrawalDays: 3 },
    ] as never[]);

    const alerts = await batchAlerts(farmId, [young, older, breeders, bare, planned, closed], TODAY);
    expect(alerts.map((a) => [a.code, a.kind, a.subject, a.date, a.day])).toEqual([
      ["B-2026-02", "vaccine-overdue", "Gumboro (IBD)", "2026-11-27", 14],
      ["B-2026-02", "vaccine-due", "Newcastle Lasota booster", "2026-12-04", 21],
      ["B-2026-03", "vaccine-due", "Newcastle (Lasota or B1)", "2026-12-03", 7],
      ["B-2026-01", "cocks", "1 to 20", null, null],
      ["B-2026-04", "cocks", "no cocks", null, null],
      ["B-2026-03", "withdrawal", "2026-12-06", "2026-12-06", null],
    ]);
    expect(alerts.find((a) => a.kind === "vaccine-due")!.href).toBe(`/batches/${older.id}?tab=health`);
    expect(alerts.find((a) => a.kind === "cocks")!.href).toBe(`/batches/${breeders.id}`);
  });

  it("has nothing to say with no open batches", async () => {
    expect(await batchAlerts(String(oid()), [], TODAY)).toEqual([]);
    expect(await batchAlerts(String(oid()), [batch({ phase: "closed", status: "closed" })], TODAY)).toEqual([]);
  });
});
