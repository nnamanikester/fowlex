import "server-only";

import { addMonths } from "./points";
import { businessForecast } from "./series";
import { connectDb } from "@/lib/db";
import { monthPnl } from "@/lib/finance/pnl";
import { FarmModel } from "@/models/farm";
import { ForecastSnapshotModel } from "@/models/forecast-snapshot";
import { everyBusiness } from "@/lib/tenancy/jobs";

/** Months ahead each snapshot keeps. */
export const SNAPSHOT_AHEAD = 6;

/**
 * Saves the farm's forecast as it stands at the start of this month, once: run again in the same
 * month, it keeps the first. Null when there's no history to forecast from yet.
 */
export async function takeSnapshot(farmId: string, today: string) {
  await connectDb();
  const month = today.slice(0, 7);
  const kept = await ForecastSnapshotModel.findOne({ farmId, month }).lean();
  if (kept) return { month, created: false };
  const f = await businessForecast(farmId, today, SNAPSHOT_AHEAD);
  if (!f.revenue.method) return null;
  const ahead = (m: typeof f.revenue) => m.points.filter((p) => p.actualKobo === null);
  const [income, costs, profit] = [ahead(f.revenue), ahead(f.costs), ahead(f.profit)];
  const saved = await ForecastSnapshotModel.updateOne(
    { farmId, month },
    {
      $setOnInsert: {
        farmId,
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

/** The 1st of each month (vercel.json): every farm's snapshot. How many were saved. */
export async function takeAllSnapshots(today: string) {
  return everyBusiness(async () => {
    await connectDb();
    const farms = await FarmModel.find({}, { _id: 1 }).lean();
    let saved = 0;
    for (const farm of farms) if ((await takeSnapshot(String(farm._id), today))?.created) saved++;
    return saved;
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
export async function forecastAccuracy(farmId: string, today: string): Promise<Accuracy> {
  await connectDb();
  const current = today.slice(0, 7);
  const snapshots = await ForecastSnapshotModel.find({
    farmId,
    month: { $lt: current, $gte: addMonths(current, -12) },
  })
    .sort({ month: 1 })
    .lean();
  const rows = await Promise.all(
    snapshots.map(async (s) => ({ s, first: s.points[0], actual: await monthPnl(farmId, s.month, "accrual", today) })),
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
