import "server-only";

import { Types } from "mongoose";

import { intakeGrams } from "./share-rules";
import { batchesOver } from "./sharing";
import { type Category, trackingOf } from "./rules";
import { ageOn } from "@/lib/batches/rules";
import { addDays } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { InventoryItemModel } from "@/models/inventory-item";
import { StockMovementModel } from "@/models/stock-movement";

import type { CountedFeed } from "@/lib/batches/kpis";

const NONE: CountedFeed = { counts: false, lastCount: null, sharedKg: 0, aboutKg: 0, entries: [] };
const round1 = (x: number) => Math.round(x * 10) / 10;
const days = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};

/** Kg in one unit of a feed item: its bag's kg, 1 for kg. */
const kgOf = (i: { unit: string; unitKg?: number | null }) => (i.unit === "kg" ? 1 : (i.unitKg ?? 0));

/** The farm's feed items: which are counted, and the kg in a unit of each. */
async function feedsOf(farmId: string) {
  const items = await InventoryItemModel.find(
    { farmId, category: "feed" },
    { unit: 1, unitKg: 1, logDaily: 1, archived: 1, category: 1 },
  )
    .setOptions({ withDeleted: true })
    .lean();
  const kg = new Map(items.map((i) => [String(i._id), kgOf(i)]));
  const counted = items
    .filter((i) => !i.archived && trackingOf({ category: i.category as Category, logDaily: i.logDaily }) === "count")
    .map((i) => i._id);
  return { ids: items.map((i) => i._id), kg, counted };
}

/** The last day the farm's counted feed was counted: a store count's line, or a count on the item's page. */
export async function lastFeedCount(farmId: string, counted: Types.ObjectId[]) {
  if (!counted.length) return null;
  const last = await StockMovementModel.findOne(
    { farmId, itemId: { $in: counted }, $or: [{ "source.kind": "count" }, { type: "adjustment" }] },
    { date: 1 },
  )
    .sort({ date: -1 })
    .lean();
  return last?.date ?? null;
}

/**
 * The feed each batch ate that its logs don't say (Phase 14.4): its shares of the counts, each
 * spread over the days it covers, and since the last count, "about" what its birds ate for their
 * age and number, replaced when the next count comes. Nothing for a farm that logs all its feed.
 */
export async function countedFeed(farmId: string, batchIds: string[], today: string) {
  await connectDb();
  const out = new Map<string, CountedFeed>(batchIds.map((id) => [id, { ...NONE, entries: [] }]));
  const ids = batchIds.filter((id) => Types.ObjectId.isValid(id));
  if (!ids.length) return out;
  const feeds = await feedsOf(farmId);
  if (!feeds.ids.length) return out;
  const [shares, lastCount] = await Promise.all([
    StockMovementModel.find(
      {
        farmId,
        batchId: { $in: ids.map((id) => new Types.ObjectId(id)) },
        itemId: { $in: feeds.ids },
        "source.kind": "count",
        quantity: { $lt: 0 },
      },
      { batchId: 1, itemId: 1, date: 1, quantity: 1, sharedFrom: 1 },
    ).lean(),
    lastFeedCount(farmId, feeds.counted),
  ]);
  for (const s of shares) {
    const cf = out.get(String(s.batchId))!;
    const kg = -s.quantity * (feeds.kg.get(String(s.itemId)) ?? 0);
    const over = days(s.sharedFrom && s.sharedFrom <= s.date ? s.sharedFrom : s.date, s.date);
    for (const date of over) cf.entries.push({ date, kg: kg / over.length, about: false });
    cf.sharedKg += kg;
  }
  const counts = feeds.counted.length > 0;
  // Since the last count (or since the counted feed came in): what the birds likely ate.
  let from: string | null = lastCount ? addDays(lastCount, 1) : null;
  if (counts && !from) {
    const first = await StockMovementModel.findOne({ farmId, itemId: { $in: feeds.counted } }, { date: 1 })
      .sort({ date: 1 })
      .lean();
    from = first?.date ?? null;
  }
  if (counts && from && from <= today) {
    const span = days(from, today);
    for (const b of await batchesOver(farmId, span, ids)) {
      const cf = out.get(b.id)!;
      for (const date of span) {
        if (date < b.placedOn) continue;
        const kg = (Math.max(0, b.alive(date)) * intakeGrams(b.type, ageOn(b, date))) / 1000;
        if (kg > 0) {
          cf.entries.push({ date, kg, about: true });
          cf.aboutKg += kg;
        }
      }
    }
  }
  for (const cf of out.values()) {
    cf.counts = counts;
    cf.lastCount = lastCount;
    cf.sharedKg = round1(cf.sharedKg);
    cf.aboutKg = round1(cf.aboutKg);
  }
  return out;
}
