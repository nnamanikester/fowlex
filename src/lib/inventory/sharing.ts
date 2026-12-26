import "server-only";

import { Types } from "mongoose";

import { daysCovered, ruleOf, type ShareBatch, shareWeights, splitExactly } from "./share-rules";
import { type Category, trackingOf } from "./rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { placedCount } from "@/lib/batches/rules";
import { spreadLogs } from "@/lib/batches/kpis";
import { BatchModel } from "@/models/batch";
import { DailyLogModel } from "@/models/daily-log";
import { InventoryItemModel } from "@/models/inventory-item";
import { SalesOrderModel } from "@/models/sales-order";
import { StockMovementModel } from "@/models/stock-movement";

/**
 * The day of the item's last count before this one: its last adjustment (a count, from the store
 * count or its own page), else its first movement, so the use is spread over the days since.
 */
export async function lastCounted(farmId: string, itemId: Types.ObjectId, countId: Types.ObjectId, day: string) {
  const counted = await StockMovementModel.findOne(
    {
      farmId,
      itemId,
      date: { $lte: day },
      $or: [{ type: "adjustment" }, { "source.kind": "count" }],
      "source.id": { $ne: countId },
    },
    { date: 1 },
  )
    .sort({ date: -1 })
    .lean();
  if (counted) return counted.date;
  const first = await StockMovementModel.findOne({ farmId, itemId }, { date: 1 }).sort({ date: 1 }).lean();
  return first?.date ?? null;
}

/**
 * The farm's open batches with birds by the last of these days (or just `only`), each with its
 * birds alive day by day.
 */
export async function batchesOver(farmId: string, days: string[], only?: string[]): Promise<ShareBatch[]> {
  const last = days.at(-1)!;
  const batches = await BatchModel.find(
    {
      farmId,
      status: { $ne: "closed" },
      pickedUp: { $ne: false },
      placedOn: { $lte: last },
      ...(only && { _id: { $in: only.filter((id) => Types.ObjectId.isValid(id)) } }),
    },
    { type: 1, placedOn: 1, ageAtPlacementDays: 1, delivered: 1, deadOnArrival: 1 },
  ).lean();
  if (!batches.length) return [];
  const ids = batches.map((b) => b._id);
  const [logs, orders] = await Promise.all([
    DailyLogModel.find(
      { farmId, batchId: { $in: ids }, date: { $lte: last } },
      { batchId: 1, date: 1, endDate: 1, deaths: 1, culls: 1, sold: 1 },
    ).lean(),
    SalesOrderModel.find(
      { "lines.batchId": { $in: ids }, status: { $in: ["delivered", "invoiced"] }, deliveredOn: { $lte: last } },
      { lines: 1, deliveredOn: 1 },
    ).lean(),
  ]);
  return batches.map((b) => {
    const id = String(b._id);
    // Birds gone by each day: deaths, culls and birds taken from logs (a week's log spread over its
    // days), and birds delivered on orders.
    const gone = new Map<string, number>();
    const add = (day: string, n: number) => gone.set(day, (gone.get(day) ?? 0) + n);
    for (const l of spreadLogs(
      logs
        .filter((l) => String(l.batchId) === id)
        .map((l) => ({ ...l, sold: l.sold ?? 0, feedKg: 0, avgWeightGrams: null })),
    ))
      add(l.date, l.deaths + l.culls + l.sold);
    for (const o of orders)
      for (const line of o.lines)
        if (line.batchId && String(line.batchId) === id && o.deliveredOn) add(o.deliveredOn, line.birds);
    const placed = placedCount({ delivered: b.delivered, deadOnArrival: b.deadOnArrival ?? 0 });
    const byDay = [...gone].sort(([a], [c]) => a.localeCompare(c));
    return {
      id,
      type: b.type === "layer" ? "layer" : "broiler",
      placedOn: b.placedOn,
      ageAtPlacementDays: b.ageAtPlacementDays ?? 0,
      // Birds alive through a day: placed, less those gone the days before it.
      alive: (day: string) => placed - byDay.filter(([d]) => d < day).reduce((n, [, x]) => n + x, 0),
    };
  });
}

/**
 * What a count found used of one item, shared across the batches that had birds since its last
 * count (Phase 14.3): feed by what each batch's birds eat for their age and number, charcoal to the
 * batches still brooding, the rest by bird-days. The shares add up exactly to what was used. None
 * for an item that isn't counted (drugs, vaccines, eggs, equipment), one the farm logs every day
 * (its logs say which batch), or when no batch had birds: the count then stays as it is.
 */
export async function countShares(
  actor: Pick<CurrentUser, "farmId">,
  { itemId, day, used, countId }: { itemId: string; day: string; used: number; countId: string },
) {
  const item = await InventoryItemModel.findOne(
    { _id: itemId, farmId: actor.farmId },
    { category: 1, name: 1, logDaily: 1 },
  ).lean();
  if (!item || trackingOf({ category: item.category as Category, logDaily: item.logDaily }) !== "count") return [];
  const since = await lastCounted(actor.farmId, item._id, new Types.ObjectId(countId), day);
  const days = daysCovered(since, day);
  const batches = await batchesOver(actor.farmId, days);
  const weights = shareWeights(ruleOf({ category: item.category as Category, name: item.name }), batches, days);
  const shares = splitExactly(used, weights);
  return [...shares].map(([batchId, quantity]) => ({ batchId, quantity, from: days[0], to: day }));
}
