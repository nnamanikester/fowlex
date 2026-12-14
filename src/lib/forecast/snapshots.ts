import "server-only";

import { addMonths } from "./points";
import { businessForecast } from "./series";
import { connectDb } from "@/lib/db";
import { monthPnl } from "@/lib/finance/pnl";
import { wholeBusiness } from "@/lib/finance/scope";
import { currentBusiness } from "@/lib/tenancy/context";
import { ForecastSnapshotModel } from "@/models/forecast-snapshot";
import { everyBusiness } from "@/lib/tenancy/jobs";

/** Months ahead each snapshot keeps. */
export const SNAPSHOT_AHEAD = 6;

/**
 * Saves the farm's forecast as it stands at the start of this month, once: run again in the same
 * month, it keeps the first. Null when there's no history to forecast from yet.
 */
export async function takeSnapshot(businessId: string, today: string) {
  await connectDb();
  const month = today.slice(0, 7);
  const kept = await ForecastSnapshotModel.findOne({ businessId, month }).lean();
  if (kept) return { month, created: false };
  const f = await businessForecast(businessId, today, SNAPSHOT_AHEAD);
  if (!f.revenue.method) return null;
  const ahead = (m: typeof f.revenue) => m.points.filter((p) => p.actualKobo === null);
  const [income, costs, profit] = [ahead(f.revenue), ahead(f.costs), ahead(f.profit)];
  const saved = await ForecastSnapshotModel.updateOne(
    { businessId, month },
    {
      $setOnInsert: {
        businessId,
        month,
        method: f.revenue.method,
        lowConfidence: f.revenue.lowConfidence,
        points: income.map((p, i) => ({
          month: p.month,
          incomeKobo: p.forecastKobo,
          incomeLowKobo: p.lowKobo,
          incomeHighKobo: p.highKobo,
          costKobo: costs[i].forecastKobo,
          profitKobo: profit[i].forecastKobo,
          profitLowKobo: profit[i].lowKobo,
          profitHighKobo: profit[i].highKobo,
        })),
        deletedAt: null,
        createdBy: null,
      },
    },
    { upsert: true },
  ).catch((e: { code?: number }) => {
    // Two runs at once: the other one saved it.
    if (e.code === 11000) return null;
    throw e;
  });
  return { month, created: !!saved?.upsertedCount };
}

/** The 1st of each month (vercel.json): every business's snapshot. How many were saved. */
export async function takeAllSnapshots(today: string) {
  return everyBusiness(async () => {
    await connectDb();
    return (await takeSnapshot(currentBusiness()!, today))?.created ? 1 : 0;
  });
}

export type AccuracyRow = {
  month: string;
  /** What the forecast on the month's 1st said for it, and its likely range. */
  forecastKobo: number;
  lowKobo: number;
  highKobo: number;
  actualKobo: number;
  /** How far off it was, as a share of what happened (null when nothing happened). */
  errorPct: number | null;
  inRange: boolean;
};

export type Accuracy = { income: AccuracyRow[]; profit: AccuracyRow[] };

/**
 * How the forecast did: each whole month that had a snapshot taken at its start, against what
 * happened (as invoiced), for income and profit. The last twelve, oldest first.
 */
export async function forecastAccuracy(businessId: string, today: string): Promise<Accuracy> {
  await connectDb();
  const current = today.slice(0, 7);
  const snapshots = await ForecastSnapshotModel.find({
    businessId,
    month: { $lt: current, $gte: addMonths(current, -12) },
  })
    .sort({ month: 1 })
    .lean();
  const rows = await Promise.all(
    snapshots.map(async (s) => ({
      s,
      first: s.points[0],
      actual: await monthPnl(wholeBusiness(businessId), s.month, "accrual", today),
    })),
  );
  const row = (month: string, forecastKobo: number, lowKobo: number, highKobo: number, actualKobo: number) => ({
    month,
    forecastKobo,
    lowKobo,
    highKobo,
    actualKobo,
    errorPct: actualKobo ? Math.round(((forecastKobo - actualKobo) / Math.abs(actualKobo)) * 1000) / 10 : null,
    inRange: lowKobo <= actualKobo && actualKobo <= highKobo,
  });
  const usable = rows.filter((r) => r.first?.month === r.s.month);
  return {
    income: usable.map(({ s, first, actual }) =>
      row(s.month, first.incomeKobo, first.incomeLowKobo, first.incomeHighKobo, actual.incomeKobo),
    ),
    profit: usable.map(({ s, first, actual }) =>
      row(s.month, first.profitKobo, first.profitLowKobo, first.profitHighKobo, actual.profitKobo),
    ),
  };
}
