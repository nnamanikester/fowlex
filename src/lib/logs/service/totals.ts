import "server-only";

import { Types } from "mongoose";

import { connectDb } from "@/lib/db";
import { DailyLogModel } from "@/models/daily-log";
import { SalesOrderModel } from "@/models/sales-order";

export type LogTotals = {
  deaths: number;
  /** Birds that fell sick, over all the logs (a bird sick twice counts twice). */
  sick: number;
  culls: number;
  sold: number;
  /** A breeder flock's cocks that died. */
  cockDeaths: number;
  feedKg: number;
  days: number;
  /** The latest weighing, if any. */
  lastWeight: { date: string; grams: number } | null;
  /** Layers: eggs collected (cracked ones too) and cracked. */
  eggs: { collected: number; cracked: number };
};
export const NO_TOTALS: LogTotals = {
  deaths: 0,
  sick: 0,
  culls: 0,
  sold: 0,
  cockDeaths: 0,
  feedKg: 0,
  days: 0,
  lastWeight: null,
  eggs: { collected: 0, cracked: 0 },
};

/**
 * Each batch's totals from its logs, in one aggregation. Birds sold count both the birds logged
 * as taken and those delivered on sales orders, so the live count follows every sale. `excludeLogId`
 * leaves one log out.
 */
export async function logTotals(
  /** The batches' farm, or farms (a business's batches). */
  farmId: string | Types.ObjectId[],
  batchIds: string[],
  excludeLogId?: string,
) {
  await connectDb();
  const ids = batchIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
  const rows = await DailyLogModel.aggregate<
    Omit<LogTotals, "eggs"> & {
      _id: Types.ObjectId;
      weights: { date: string; grams: number }[];
      eggsCollected: number;
      eggsCracked: number;
    }
  >([
    {
      $match: {
        farmId: typeof farmId === "string" ? new Types.ObjectId(farmId) : { $in: farmId },
        batchId: { $in: ids },
        ...(excludeLogId && Types.ObjectId.isValid(excludeLogId) && { _id: { $ne: new Types.ObjectId(excludeLogId) } }),
      },
    },
    { $sort: { date: 1 } },
    {
      $group: {
        _id: "$batchId",
        deaths: { $sum: "$deaths" },
        sick: { $sum: { $ifNull: ["$sick", 0] } },
        culls: { $sum: "$culls" },
        sold: { $sum: "$sold" },
        cockDeaths: { $sum: { $ifNull: ["$cockDeaths", 0] } },
        feedKg: { $sum: "$feedKg" },
        eggsCollected: { $sum: { $ifNull: ["$eggs.collected", 0] } },
        eggsCracked: { $sum: { $ifNull: ["$eggs.cracked", 0] } },
        // A week's or month's log counts every day it covers.
        days: {
          $sum: {
            $cond: [
              { $gt: ["$endDate", null] },
              {
                $add: [
                  1,
                  {
                    $dateDiff: {
                      startDate: { $dateFromString: { dateString: "$date" } },
                      endDate: { $dateFromString: { dateString: "$endDate" } },
                      unit: "day",
                    },
                  },
                ],
              },
              1,
            ],
          },
        },
        weights: {
          $push: { $cond: [{ $gt: ["$avgWeightGrams", 0] }, { date: "$date", grams: "$avgWeightGrams" }, "$$REMOVE"] },
        },
      },
    },
  ]);
  const totals = new Map(
    rows.map((r) => [
      String(r._id),
      {
        deaths: r.deaths,
        sick: r.sick,
        culls: r.culls,
        sold: r.sold,
        cockDeaths: r.cockDeaths,
        feedKg: Math.round(r.feedKg * 10) / 10,
        days: r.days,
        lastWeight: r.weights.at(-1) ?? null,
        eggs: { collected: r.eggsCollected, cracked: r.eggsCracked },
      } satisfies LogTotals,
    ]),
  );
  for (const [batchId, birds] of await deliveredBirds(ids)) {
    const t = totals.get(batchId) ?? { ...NO_TOTALS };
    totals.set(batchId, { ...t, sold: t.sold + birds });
  }
  return totals;
}

/** Birds each batch has delivered on sales orders (delivered or since invoiced). */
async function deliveredBirds(ids: Types.ObjectId[]) {
  if (!ids.length) return [];
  // Orders are the business's; the batches pin which of them count.
  const rows = await SalesOrderModel.aggregate<{ _id: Types.ObjectId; birds: number }>([
    { $match: { "lines.batchId": { $in: ids }, status: { $in: ["delivered", "invoiced"] } } },
    { $unwind: "$lines" },
    { $match: { "lines.batchId": { $in: ids } } },
    { $group: { _id: "$lines.batchId", birds: { $sum: "$lines.birds" } } },
  ]);
  return rows.map((r) => [String(r._id), r.birds] as const);
}
