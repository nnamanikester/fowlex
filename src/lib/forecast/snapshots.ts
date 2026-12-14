import "server-only";

import { addMonths } from "./points";
import { businessForecast } from "./series";
import { connectDb } from "@/lib/db";
import { monthPnl } from "@/lib/finance/pnl";
import { farmOptions } from "@/lib/farms/options";
import { type Scope, wholeBusiness } from "@/lib/finance/scope";
import { currentBusiness } from "@/lib/tenancy/context";
import { ForecastSnapshotModel } from "@/models/forecast-snapshot";
import { everyBusiness } from "@/lib/tenancy/jobs";

/** Months ahead each snapshot keeps. */
export const SNAPSHOT_AHEAD = 6;

/** Whose snapshot: the business's (farmId null) or one farm's. */
const owner = (scope: Scope) => ({ businessId: scope.businessId, farmId: scope.farmId });

/**
 * Saves the forecast of the whole business, or of one farm, as it stands at the start of this
 * month, once: run again in the same month, it keeps the first. Null when there's no history to
 * forecast from yet.
 */
export async function takeSnapshot(scope: Scope, today: string) {
  await connectDb();
  const month = today.slice(0, 7);
  const kept = await ForecastSnapshotModel.findOne({ ...owner(scope), month }).lean();
  if (kept) return { month, created: false };
  const f = await businessForecast(scope, today, SNAPSHOT_AHEAD);
  if (!f.revenue.method) return null;
  const ahead = (m: typeof f.revenue) => m.points.filter((p) => p.actualKobo === null);
  const [income, costs, profit] = [ahead(f.revenue), ahead(f.costs), ahead(f.profit)];
  const saved = await ForecastSnapshotModel.updateOne(
    { ...owner(scope), month },
    {
      $setOnInsert: {
        ...owner(scope),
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

/**
 * The 1st of each month (vercel.json): every business's snapshot, and each of its working farms'
 * when it has more than one. How many were saved.
 */
export async function takeAllSnapshots(today: string) {
  return everyBusiness(
    async () => {
      await connectDb();
      const businessId = currentBusiness()!;
      const farms = await farmOptions(businessId);
      const scopes = [
        wholeBusiness(businessId),
        ...(farms.length > 1 ? farms.map((f) => ({ businessId, farmId: f.id })) : []),
      ];
      let saved = 0;
      for (const scope of scopes) if ((await takeSnapshot(scope, today))?.created) saved++;
      return saved;
    },
    { writes: true },
  );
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
 * How the forecast did, for the whole business or one farm: each whole month that had a snapshot
 * taken at its start, against what happened (as invoiced), for income and profit. The last twelve,
 * oldest first.
 */
export async function forecastAccuracy(scope: Scope, today: string): Promise<Accuracy> {
  await connectDb();
  const current = today.slice(0, 7);
  const snapshots = await ForecastSnapshotModel.find({
    ...owner(scope),
    month: { $lt: current, $gte: addMonths(current, -12) },
  })
    .sort({ month: 1 })
    .lean();
  const rows = await Promise.all(
    snapshots.map(async (s) => ({
      s,
      first: s.points[0],
      actual: await monthPnl(scope, s.month, "accrual", today),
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
