import "server-only";

import { Types } from "mongoose";

import { spreadLogs } from "@/lib/batches/kpis";
import { placedCount } from "@/lib/batches/rules";
import { addDays } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { depreciationFor } from "@/lib/assets/rules";
import { COST_OF_EXPENSE } from "./batch-costs";
import { AssetModel } from "@/models/asset";
import { BatchModel } from "@/models/batch";
import { DailyLogModel } from "@/models/daily-log";
import { ExpenseModel } from "@/models/expense";
import { SalesOrderModel } from "@/models/sales-order";
import { farmsOf, type Scope, wholeBusiness } from "./scope";

/** `2026-11` → its first and last day. */
export function monthBounds(month: string) {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

/** The months from one date's to another's, inclusive: `2026-10`, `2026-11`… */
export function monthsBetween(from: string, to: string) {
  const months: string[] = [];
  let [y, m] = from.slice(0, 7).split("-").map(Number);
  const end = to.slice(0, 7);
  for (;;) {
    const month = `${y}-${String(m).padStart(2, "0")}`;
    if (month > end) return months;
    months.push(month);
    m += 1;
    if (m > 12) [y, m] = [y + 1, 1];
  }
}

/**
 * A batch's bird-days from `from` to `to`: each day it was on the farm, the birds alive that
 * morning (placed, less every death, cull and sale on the days before).
 */
export function birdDays(
  batch: { placedOn: string; closedOn: string | null; placed: number },
  removals: { date: string; birds: number }[],
  from: string,
  to: string,
) {
  const start = batch.placedOn > from ? batch.placedOn : from;
  const end = batch.closedOn && batch.closedOn < to ? batch.closedOn : to;
  if (start > end) return 0;
  const gone = (day: string) => removals.reduce((n, r) => (r.date < day ? n + r.birds : n), 0);
  let total = 0;
  for (let day = start; day <= end; day = addDays(day, 1)) total += Math.max(0, batch.placed - gone(day));
  return total;
}

/**
 * Split `kobo` in proportion to each batch's bird-days. Shares are whole kobo and always add up
 * to the total: the kobo lost to rounding go to the largest remainders.
 */
export function splitByBirdDays(kobo: number, days: Map<string, number>) {
  const all = [...days.values()].reduce((a, b) => a + b, 0);
  const shares = new Map([...days.keys()].map((id) => [id, 0]));
  if (!all || !kobo) return shares;
  const exact = [...days].map(([id, d]) => ({ id, value: (kobo * d) / all }));
  for (const { id, value } of exact) shares.set(id, Math.floor(value));
  let left = kobo - [...shares.values()].reduce((a, b) => a + b, 0);
  for (const { id } of exact.sort((a, b) => (b.value % 1) - (a.value % 1) || a.id.localeCompare(b.id))) {
    if (left <= 0) break;
    shares.set(id, shares.get(id)! + 1);
    left -= 1;
  }
  return shares;
}

export type MonthOverhead = {
  month: string;
  /** Approved expenses not charged to a batch (rent, power, fuel, salaried staff…); stock bought counts as it's used. */
  expensesKobo: number;
  /** The month's depreciation of equipment. */
  depreciationKobo: number;
  totalKobo: number;
  batches: { batchId: string; code: string; birdDays: number; shareKobo: number }[];
  /** Shared costs from a month with no birds to share them with. */
  unsharedKobo: number;
};

/** One farm's shared costs, or (farm "") the whole business's, for a month. */
type Pot = { expensesKobo: number; depreciationKobo: number };

/**
 * A month's shared costs and each batch's share of them, by bird-days. A month still running is
 * shared up to `today`.
 *
 * A farm's own shared costs go to its batches; the costs the whole business shares (an expense or
 * asset with no farm) go to all the business's batches. A farm's month is its own costs and its
 * batches' part of the business's; the business's month is all of them.
 */
export async function monthOverhead(scope: Scope, month: string, today: string): Promise<MonthOverhead> {
  await connectDb();
  const bounds = monthBounds(month);
  const to = bounds.to < today ? bounds.to : today;
  const business = new Types.ObjectId(scope.businessId);
  const farms = await farmsOf(wholeBusiness(scope.businessId));

  const [expenses, assets, batches] = await Promise.all([
    ExpenseModel.aggregate<{ _id: Types.ObjectId | null; kobo: number }>([
      {
        $match: {
          businessId: business,
          batchId: null,
          // The hatchery's running costs go to the eggs being hatched, not the flocks.
          hatchery: { $ne: true },
          approval: { $in: ["approved", null] },
          capital: { $ne: true },
          deletedAt: null,
          date: { $gte: bounds.from, $lte: bounds.to },
        },
      },
      { $group: { _id: { $ifNull: ["$farmId", null] }, kobo: { $sum: COST_OF_EXPENSE } } },
    ]),
    // Incubators depreciate into the eggs they hatch.
    AssetModel.find(
      { businessId: business, kind: { $ne: "incubator" } },
      { farmId: 1, costKobo: 1, salvageKobo: 1, purchasedOn: 1, usefulLifeMonths: 1, disposedOn: 1 },
    ).lean(),
    BatchModel.find(
      {
        farmId: { $in: farms },
        placedOn: { $lte: to },
        $or: [{ closedOn: null }, { closedOn: { $gte: bounds.from } }],
      },
      { farmId: 1, code: 1, placedOn: 1, closedOn: 1, delivered: 1, deadOnArrival: 1 },
    )
      .sort({ placedOn: 1, code: 1 })
      .lean(),
  ]);

  // Each farm's pot, and the business's ("").
  const pots = new Map<string, Pot>();
  const pot = (farmId: unknown) => {
    const key = farmId ? String(farmId) : "";
    if (!pots.has(key)) pots.set(key, { expensesKobo: 0, depreciationKobo: 0 });
    return pots.get(key)!;
  };
  for (const e of expenses) pot(e._id).expensesKobo += e.kobo;
  for (const a of assets) pot(a.farmId).depreciationKobo += depreciationFor(a, month);

  const removals = await removalsOf(
    farms,
    batches.map((b) => b._id),
  );
  const days = new Map(
    batches.map((b) => [
      String(b._id),
      birdDays(
        { placedOn: b.placedOn, closedOn: b.closedOn ?? null, placed: placedCount(b) },
        removals.get(String(b._id)) ?? [],
        bounds.from,
        to,
      ),
    ]),
  );
  for (const [id, d] of days) if (!d) days.delete(id);
  const farmOf = new Map(batches.map((b) => [String(b._id), String(b.farmId)]));
  const inScope = (farmId: string) => !scope.farmId || farmId === scope.farmId;

  const shares = new Map<string, number>();
  const give = (split: Map<string, number>) => {
    for (const [id, kobo] of split) shares.set(id, (shares.get(id) ?? 0) + kobo);
  };
  let expensesKobo = 0;
  let depreciationKobo = 0;
  let unsharedKobo = 0;
  for (const [key, { expensesKobo: e, depreciationKobo: d }] of pots) {
    if (key) {
      // A farm's own: shared by its batches, or unshared with none on it.
      if (!inScope(key)) continue;
      const own = new Map([...days].filter(([id]) => farmOf.get(id) === key));
      expensesKobo += e;
      depreciationKobo += d;
      if (own.size) give(splitByBirdDays(e + d, own));
      else unsharedKobo += e + d;
      continue;
    }
    // The whole business's: shared by all its batches; a farm takes its batches' part.
    if (!days.size) {
      if (!scope.farmId) {
        expensesKobo += e;
        depreciationKobo += d;
        unsharedKobo += e + d;
      }
      continue;
    }
    const mine = (split: Map<string, number>) => new Map([...split].filter(([id]) => inScope(farmOf.get(id)!)));
    const fromExpenses = mine(splitByBirdDays(e, days));
    const fromDepreciation = mine(splitByBirdDays(d, days));
    expensesKobo += [...fromExpenses.values()].reduce((a, b) => a + b, 0);
    depreciationKobo += [...fromDepreciation.values()].reduce((a, b) => a + b, 0);
    give(fromExpenses);
    give(fromDepreciation);
  }

  return {
    month,
    expensesKobo,
    depreciationKobo,
    totalKobo: expensesKobo + depreciationKobo,
    batches: batches
      .filter((b) => days.has(String(b._id)) && inScope(String(b.farmId)))
      .map((b) => ({
        batchId: String(b._id),
        code: b.code,
        birdDays: Math.round(days.get(String(b._id))!),
        shareKobo: shares.get(String(b._id)) ?? 0,
      })),
    unsharedKobo,
  };
}

/** Each batch's share of the shared costs, every month from placing to closing (or today). */
export async function batchOverhead(
  scope: Scope,
  batch: { id: string; placedOn: string; closedOn: string | null },
  today: string,
) {
  const end = batch.closedOn && batch.closedOn < today ? batch.closedOn : today;
  const months = await Promise.all(monthsBetween(batch.placedOn, end).map((m) => monthOverhead(scope, m, today)));
  return months.map((m) => ({
    month: m.month,
    shareKobo: m.batches.find((b) => b.batchId === batch.id)?.shareKobo ?? 0,
  }));
}

/** Birds leaving each batch, by day: deaths, culls and sales from logs, and deliveries on orders. */
async function removalsOf(farms: Types.ObjectId[], ids: Types.ObjectId[]) {
  const out = new Map<string, { date: string; birds: number }[]>();
  if (!ids.length) return out;
  const [logs, orders] = await Promise.all([
    DailyLogModel.find(
      { farmId: { $in: farms }, batchId: { $in: ids } },
      { batchId: 1, date: 1, endDate: 1, deaths: 1, culls: 1, sold: 1, feedKg: 1, avgWeightGrams: 1 },
    ).lean(),
    SalesOrderModel.find(
      { status: { $in: ["delivered", "invoiced"] }, "lines.batchId": { $in: ids } },
      { deliveredOn: 1, deliveryDate: 1, lines: 1 },
    ).lean(),
  ]);
  const push = (id: string, date: string, birds: number) => {
    if (!birds) return;
    if (!out.has(id)) out.set(id, []);
    out.get(id)!.push({ date, birds });
  };
  for (const log of logs) {
    // A week's or month's log is spread evenly over its days.
    for (const day of spreadLogs([
      { ...log, endDate: log.endDate ?? null, avgWeightGrams: log.avgWeightGrams ?? null },
    ]))
      push(String(log.batchId), day.date, day.deaths + day.culls + day.sold);
  }
  for (const order of orders) {
    for (const line of order.lines) {
      if (line.batchId && ids.some((id) => id.equals(line.batchId!)))
        push(String(line.batchId), order.deliveredOn ?? order.deliveryDate, line.birds);
    }
  }
  return out;
}
