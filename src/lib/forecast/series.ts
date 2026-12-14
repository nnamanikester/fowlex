import "server-only";

import { bestFit, type Method } from "./holt";
import { addMonths, forecastPoints, type ForecastPoint } from "./points";
import { connectDb } from "@/lib/db";
import { monthsBetween } from "@/lib/finance/overhead";
import { monthPnl } from "@/lib/finance/pnl";
import { eitherFilter, farmsOf, type Scope } from "@/lib/finance/scope";
import { BatchModel } from "@/models/batch";
import { ExpenseModel } from "@/models/expense";
import { InvoiceModel } from "@/models/invoice";

/** At most three years of history: older months say little about the next few. */
export const HISTORY_MONTHS = 36;

export type MeasureForecast = { method: Method | null; lowConfidence: boolean; points: ForecastPoint[] };

export type BusinessForecast = {
  /** Whole months behind today, oldest first. */
  history: { month: string; incomeKobo: number; costKobo: number; profitKobo: number }[];
  /** The months forecast, from this one. */
  months: string[];
  revenue: MeasureForecast;
  costs: MeasureForecast;
  profit: MeasureForecast;
};

/**
 * The first month the business (or one farm) did anything: placed a batch, spent or invoiced. A
 * farm's income is its batches', so a farm starts with its first batch or its own first cost.
 */
async function firstMonth(scope: Scope) {
  const [batch, expense, invoice] = await Promise.all([
    BatchModel.findOne({ farmId: { $in: await farmsOf(scope) } }, { placedOn: 1 })
      .sort({ placedOn: 1 })
      .lean(),
    ExpenseModel.findOne(eitherFilter(scope), { date: 1 }).sort({ date: 1 }).lean(),
    scope.farmId
      ? null
      : InvoiceModel.findOne({ businessId: scope.businessId }, { issueDate: 1 }).sort({ issueDate: 1 }).lean(),
  ]);
  const days = [batch?.placedOn, expense?.date, invoice?.issueDate].filter((d): d is string => !!d).sort();
  return days[0]?.slice(0, 7) ?? null;
}

/**
 * Revenue, costs and profit by month (as invoiced), and each forecast `ahead` months from this
 * one: Holt's trend, a straight line under six months of history, Holt-Winters after two years.
 * The month in progress isn't history yet: it's the first month forecast. Profit is revenue less
 * costs, so the three always agree; its range comes from how profit itself has moved.
 */
export async function businessForecast(scope: Scope, today: string, ahead = 6): Promise<BusinessForecast> {
  await connectDb();
  const current = today.slice(0, 7);
  const months = Array.from({ length: ahead }, (_, i) => addMonths(current, i));
  const first = await firstMonth(scope);
  const from = first && first > addMonths(current, -HISTORY_MONTHS) ? first : addMonths(current, -HISTORY_MONTHS);
  const lastWhole = addMonths(current, -1);
  const history =
    first && first <= lastWhole
      ? (
          await Promise.all(
            monthsBetween(`${from}-01`, `${lastWhole}-01`).map((m) => monthPnl(scope, m, "accrual", today)),
          )
        ).map((m) => ({ month: m.month, incomeKobo: m.incomeKobo, costKobo: m.costKobo, profitKobo: m.profitKobo }))
      : [];

  const fitOf = (values: number[]) => bestFit(values);
  const revenueFit = fitOf(history.map((m) => m.incomeKobo));
  const costFit = fitOf(history.map((m) => m.costKobo));
  const profitFit = fitOf(history.map((m) => m.profitKobo));
  const measure = (
    key: "incomeKobo" | "costKobo" | "profitKobo",
    fit: ReturnType<typeof bestFit>,
    ahead_: { mean: number; low: number; high: number }[] | null,
  ): MeasureForecast => ({
    method: fit?.method ?? null,
    lowConfidence: fit?.lowConfidence ?? false,
    points: forecastPoints(
      history.map((m) => ({ month: m.month, value: m[key] })),
      months,
      ahead_,
    ),
  });

  const floor = (p: { mean: number; low: number; high: number }) => ({
    mean: Math.max(0, p.mean),
    low: Math.max(0, p.low),
    high: Math.max(0, p.high),
  });
  const revenue = revenueFit?.forecast(ahead).map(floor) ?? null;
  const costs = costFit?.forecast(ahead).map(floor) ?? null;
  const profit =
    revenue && costs && profitFit
      ? profitFit.forecast(ahead).map((p, i) => {
          const mean = revenue[i].mean - costs[i].mean;
          return { mean, low: mean - (p.mean - p.low), high: mean + (p.high - p.mean) };
        })
      : null;

  return {
    history,
    months,
    revenue: measure("incomeKobo", revenueFit, revenue),
    costs: measure("costKobo", costFit, costs),
    profit: measure("profitKobo", profitFit, profit),
  };
}
