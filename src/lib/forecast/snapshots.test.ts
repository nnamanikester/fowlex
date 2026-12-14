import { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";

import { wholeBusiness } from "@/lib/finance/scope";
import { forecastAccuracy, SNAPSHOT_AHEAD, takeAllSnapshots, takeSnapshot } from "./snapshots";
import { ExpenseModel } from "@/models/expense";
import { makeFarm } from "@/test/farm";
import { ForecastSnapshotModel } from "@/models/forecast-snapshot";
import { InvoiceModel } from "@/models/invoice";
import { setupTestDb } from "@/test/db";

setupTestDb();

/** A farm (and its business) with income (₦) invoiced and rent paid in these months; the business. */
async function farm(months: Record<string, { income: number; costs: number }>) {
  const { _id: farmId, businessId } = await makeFarm({ name: "Fowlex Farms" });
  for (const [month, { income, costs }] of Object.entries(months)) {
    await ExpenseModel.collection.insertOne({
      farmId,
      businessId,
      number: `EXP-${Math.random()}`,
      category: "rent",
      date: `${month}-05`,
      amountKobo: costs * 100,
      batchId: null,
      approval: "approved",
      capital: false,
      deletedAt: null,
    });
    await InvoiceModel.collection.insertOne({
      businessId,
      customerId: new Types.ObjectId(),
      number: `INV-${Math.random()}`,
      state: "sent",
      issueDate: `${month}-10`,
      dueDate: `${month}-24`,
      orderIds: [],
      subtotalKobo: income * 100,
      discountKobo: 0,
      vatKobo: 0,
      totalKobo: income * 100,
      paidKobo: 0,
      deletedAt: null,
    });
  }
  return String(businessId);
}

// Income climbing ₦1m a month, rent a steady ₦200,000.
const HISTORY = {
  "2026-07": { income: 1_000_000, costs: 200_000 },
  "2026-08": { income: 2_000_000, costs: 200_000 },
  "2026-09": { income: 3_000_000, costs: 200_000 },
  "2026-10": { income: 4_000_000, costs: 200_000 },
};

describe("takeSnapshot", () => {
  it("keeps the forecast from the 1st, once a month", async () => {
    const businessId = await farm(HISTORY);
    expect(await takeSnapshot(wholeBusiness(businessId), "2026-11-01")).toEqual({ month: "2026-11", created: true });
    expect(await takeSnapshot(wholeBusiness(businessId), "2026-11-15")).toEqual({ month: "2026-11", created: false });
    const [s] = await ForecastSnapshotModel.find({ businessId }).lean();
    expect(s).toMatchObject({ month: "2026-11", method: "line", lowConfidence: true });
    expect(s.points).toHaveLength(SNAPSHOT_AHEAD);
    // A straight climb: ₦5m in November, rent the same, profit the difference.
    expect(s.points[0]).toMatchObject({
      month: "2026-11",
      incomeKobo: 500_000_000,
      costKobo: 20_000_000,
      profitKobo: 480_000_000,
    });
  });

  it("keeps nothing for a farm with no history, and runs for every farm", async () => {
    const { businessId: fresh } = await makeFarm({ name: "New farm" });
    expect(await takeSnapshot(wholeBusiness(String(fresh)), "2026-11-01")).toBeNull();
    await farm(HISTORY);
    await farm(HISTORY);
    expect(await takeAllSnapshots("2026-11-01")).toBe(2);
    expect(await takeAllSnapshots("2026-11-01")).toBe(0);
  });

  it("saves one when two runs start at once", async () => {
    const businessId = await farm(HISTORY);
    const runs = await Promise.all([
      takeSnapshot(wholeBusiness(businessId), "2026-11-01"),
      takeSnapshot(wholeBusiness(businessId), "2026-11-01"),
    ]);
    expect(runs.filter((r) => r?.created)).toHaveLength(1);
    expect(await ForecastSnapshotModel.countDocuments({ businessId })).toBe(1);
  });

  it("takes a duplicate key as saved by the other run, and passes other errors on", async () => {
    const businessId = await farm(HISTORY);
    const spy = vi.spyOn(ForecastSnapshotModel, "updateOne");
    spy.mockRejectedValueOnce(Object.assign(new Error("E11000"), { code: 11000 }));
    expect(await takeSnapshot(wholeBusiness(businessId), "2026-11-01")).toEqual({ month: "2026-11", created: false });
    spy.mockRejectedValueOnce(new Error("down"));
    await expect(takeSnapshot(wholeBusiness(businessId), "2026-11-01")).rejects.toThrow("down");
    spy.mockRestore();
  });
});

describe("forecastAccuracy", () => {
  it("after two monthly runs, shows the first month's forecast against what happened", async () => {
    const businessId = await farm(HISTORY);
    await takeSnapshot(wholeBusiness(businessId), "2026-11-01");
    // November came in under the climb: ₦4.5m, not ₦5m.
    await farm({}); // Another farm's numbers stay out.
    await InvoiceModel.collection.insertOne({
      businessId: new Types.ObjectId(businessId),
      customerId: new Types.ObjectId(),
      number: "INV-NOV",
      state: "sent",
      issueDate: "2026-11-10",
      dueDate: "2026-11-24",
      orderIds: [],
      subtotalKobo: 450_000_000,
      discountKobo: 0,
      vatKobo: 0,
      totalKobo: 450_000_000,
      paidKobo: 0,
      deletedAt: null,
    });
    // Still November: nothing whole to check yet.
    expect(await forecastAccuracy(wholeBusiness(businessId), "2026-11-20")).toEqual({ income: [], profit: [] });

    await takeSnapshot(wholeBusiness(businessId), "2026-12-01");
    const a = await forecastAccuracy(wholeBusiness(businessId), "2026-12-01");
    expect(a.income).toEqual([
      {
        month: "2026-11",
        forecastKobo: 500_000_000,
        lowKobo: 500_000_000,
        highKobo: 500_000_000,
        actualKobo: 450_000_000,
        // ₦500,000 over, on ₦4.5m.
        errorPct: 11.1,
        inRange: false,
      },
    ]);
    expect(a.profit[0]).toMatchObject({ month: "2026-11", forecastKobo: 480_000_000, actualKobo: 450_000_000 });
  });

  it("has no error when nothing happened", async () => {
    const businessId = await farm(HISTORY);
    await ForecastSnapshotModel.create({
      businessId,
      month: "2026-11",
      method: "holt",
      points: [
        {
          month: "2026-11",
          incomeKobo: 0,
          incomeLowKobo: 0,
          incomeHighKobo: 100,
          costKobo: 0,
          profitKobo: 0,
          profitLowKobo: -100,
          profitHighKobo: 100,
        },
      ],
    });
    const a = await forecastAccuracy(wholeBusiness(businessId), "2026-12-03");
    expect(a.income[0]).toMatchObject({ actualKobo: 0, errorPct: null, inRange: true });
  });
});
