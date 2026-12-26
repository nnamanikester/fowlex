import "server-only";

import { listItems } from "./items";
import { trackingOf } from "./rules";
import { intakeGrams } from "./share-rules";
import { batchesOver } from "./sharing";
import { ageOn, daysBetween } from "@/lib/batches/rules";
import { ledger } from "./stock";
import { monthIn, type PeriodRange } from "@/lib/analytics/period";
import { addDays } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { StockMovementModel } from "@/models/stock-movement";

/** How many days of use make the average that feed left is counted in. */
export const USE_DAYS = 7;

export type FeedItem = {
  id: string;
  name: string;
  unit: string;
  onHand: number;
  kg: number;
  /**
   * Kg used a day: between its last two counts when it's counted (Phase 14.4), else on average over
   * the last seven days.
   */
  dailyKg: number;
  /** Kg likely left now: what's in stock less about what's been used since the last count. */
  leftKg: number;
  daysLeft: number | null;
  /** The last day it was counted, when it's counted. */
  lastCount: string | null;
  /** What's left and the days are about: used since the last count, or never counted yet. */
  about: boolean;
};

export type InventoryAnalytics = {
  /** What everything in stock is worth now, and at the period's start. */
  valueKobo: number;
  startValueKobo: number;
  /** Stock's worth at the end of each month (today for this one). */
  values: { month: string; kobo: number }[];
  /** Feed in stock, likely left now (counted feed used since its count), used a day, and the days that lasts. */
  feedKg: number;
  leftKg: number;
  dailyKg: number;
  daysLeft: number | null;
  /** The feed figures are about (counted feed used since its last count, or not counted yet). */
  about: boolean;
  /** The last day feed was counted. */
  lastCount: string | null;
  feeds: FeedItem[];
  /** Kg of feed used each day of the last 30, oldest first. */
  usage: { day: string; kg: number }[];
  /** Items at or under their reorder level. */
  reorder: { id: string; name: string; unit: string; onHand: number; reorderLevel: number }[];
  /** What a unit of feed (a bag, mostly) cost each month it was bought: the average, by quantity. */
  feedCost: { month: string; kobo: number | null }[];
};

const round1 = (x: number) => Math.round(x * 10) / 10;

export async function inventoryAnalytics(
  farmId: string,
  period: PeriodRange,
  today: string,
): Promise<InventoryAnalytics> {
  await connectDb();
  const items = (await listItems(farmId)).filter((i) => !i.archived);
  const moves = await StockMovementModel.find(
    { farmId, itemId: { $in: items.map((i) => i.id) } },
    { itemId: 1, type: 1, date: 1, quantity: 1, unitCostKobo: 1, costKobo: 1, createdAt: 1, source: 1, sharedFrom: 1 },
  ).lean();
  const byItem = new Map(items.map((i) => [i.id, [] as typeof moves]));
  for (const m of moves) byItem.get(String(m.itemId))!.push(m);
  const ledgers = new Map(
    items.map((i) => [
      i.id,
      ledger(
        byItem.get(i.id)!.map((m) => ({
          id: String(m._id),
          type: m.type,
          date: m.date,
          quantity: m.quantity,
          unitCostKobo: m.unitCostKobo ?? null,
          costKobo: m.costKobo ?? null,
          createdAt: m.createdAt.toISOString(),
        })),
      ).rows,
    ]),
  );
  /** Everything's worth at the end of a day: each item's balance after its last movement by then. */
  const valueAt = (day: string) =>
    [...ledgers.values()].reduce((n, rows) => n + (rows.filter((r) => r.date <= day).at(-1)?.balanceValueKobo ?? 0), 0);

  const feeds = items.filter((i) => i.category === "feed");
  const since = addDays(today, -(USE_DAYS - 1));
  const kgOf = (f: (typeof feeds)[number]) => (f.unit === "kg" ? 1 : (f.unitKg ?? 0));
  /**
   * Kg of an item used each day: usage, with a count's share spread over the days it covers (a
   * weekly count says a week's use, not a day's).
   */
  const dailyUse = (f: (typeof feeds)[number]) => {
    const byDay = new Map<string, number>();
    for (const m of byItem.get(f.id)!) {
      if (m.quantity >= 0 || m.type !== "usage") continue;
      const from = m.sharedFrom && m.sharedFrom <= m.date ? m.sharedFrom : m.date;
      const span = daysBetween(from, m.date) + 1;
      for (let i = 0; i < span; i++) {
        const day = addDays(from, i);
        byDay.set(day, (byDay.get(day) ?? 0) + (-m.quantity * kgOf(f)) / span);
      }
    }
    return byDay;
  };
  const used = new Map(feeds.map((f) => [f.id, dailyUse(f)]));
  const usedKg = (itemId: string, from: string, to: string) =>
    [...used.get(itemId)!].filter(([d]) => d >= from && d <= to).reduce((n, [, kg]) => n + kg, 0);

  /**
   * A counted feed (Phase 14.4): it's used at the rate between its last two counts, and since the
   * last count about that much more is gone, so what's left (and the days it lasts) is "about".
   * Logged every day, it's used at the last seven days' rate, as always.
   */
  const counting = (f: (typeof feeds)[number]) => {
    const counts = byItem
      .get(f.id)!
      .filter((m) => m.type === "adjustment" || m.source?.kind === "count")
      .map((m) => m.date)
      .sort();
    const last = counts.at(-1) ?? null;
    if (!last) return null;
    // The use the counts found over the last fortnight to the last count (two counts on one day,
    // a recount, don't make one day's use look like a week's), from the first day they cover.
    const window = addDays(last, -13);
    const lines = byItem
      .get(f.id)!
      .filter(
        (m) =>
          m.date >= window &&
          m.date <= last &&
          m.quantity < 0 &&
          (m.source?.kind === "count" || m.type === "adjustment"),
      );
    const covered = lines
      .map((m) => m.sharedFrom)
      .filter((d): d is string => !!d)
      .sort()[0];
    const from =
      covered ??
      addDays(
        counts.filter((d) => d < last).at(-1) ??
          byItem
            .get(f.id)!
            .map((m) => m.date)
            .sort()[0] ??
          last,
        1,
      );
    const days = Math.max(1, daysBetween(from > last ? last : from, last) + 1);
    const kg = lines.reduce((n, m) => n + -m.quantity * kgOf(f), 0);
    return { last, daily: kg / days };
  };
  const feedRows = feeds.map((f): FeedItem => {
    const kg = f.onHand * kgOf(f);
    // Counted: at the rate between its counts; before its first count, or logged, the last week's.
    const counted = trackingOf(f) === "count" ? counting(f) : null;
    const daily = counted ? counted.daily : usedKg(f.id, since, today) / USE_DAYS;
    // Since the last count, about this much more is gone.
    const gone = counted?.last && daily > 0 ? daily * daysBetween(counted.last, today) : 0;
    const left = Math.max(0, kg - gone);
    return {
      id: f.id,
      name: f.name,
      unit: f.unit,
      onHand: f.onHand,
      kg: round1(kg),
      leftKg: round1(left),
      dailyKg: round1(daily),
      daysLeft: daily > 0 ? round1(left / daily) : null,
      lastCount: counted?.last ?? null,
      about: gone > 0,
    };
  });
  const feedKg = feeds.reduce((n, f) => n + f.onHand * kgOf(f), 0);
  let leftKg = feedRows.reduce((n, f) => n + f.leftKg, 0);
  let dailyKg = feedRows.reduce((n, f) => n + f.dailyKg, 0);
  // Feed that's counted, never counted yet and nothing used by hand: about what the birds on the farm
  // eat a day for their age, until the first count.
  const estimate = dailyKg === 0 && feeds.some((f) => trackingOf(f) === "count") && !feedRows.some((f) => f.lastCount);
  if (estimate) {
    const birds = await batchesOver(farmId, [today]);
    dailyKg = birds.reduce(
      (n, b) => n + (today < b.placedOn ? 0 : (b.alive(today) * intakeGrams(b.type, ageOn(b, today))) / 1000),
      0,
    );
    leftKg = feedKg;
  }
  const about = estimate ? dailyKg > 0 : feedRows.some((f) => f.about);
  const lastCount =
    feedRows
      .map((f) => f.lastCount)
      .filter((d): d is string => !!d)
      .sort()
      .at(-1) ?? null;

  const bought = moves.filter(
    (m) =>
      feeds.some((f) => f.id === String(m.itemId)) &&
      (m.type === "purchase" || m.type === "opening") &&
      m.quantity > 0 &&
      (m.unitCostKobo ?? 0) > 0,
  );
  return {
    valueKobo: valueAt(today),
    startValueKobo: valueAt(addDays(period.from, -1)),
    values: period.months.map((month) => {
      // Worth at the month's end, or the period's end in its last month.
      const { to } = monthIn(period, month);
      return { month, kobo: valueAt(to < today ? to : today) };
    }),
    feedKg: round1(feedKg),
    leftKg: round1(leftKg),
    dailyKg: round1(dailyKg),
    daysLeft: dailyKg > 0 ? round1(leftKg / dailyKg) : null,
    about,
    lastCount,
    feeds: feedRows.sort((a, b) => (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity) || a.name.localeCompare(b.name)),
    usage: Array.from({ length: 30 }, (_, i) => {
      const day = addDays(today, i - 29);
      return { day, kg: round1(feeds.reduce((n, f) => n + usedKg(f.id, day, day), 0)) };
    }),
    reorder: items
      .filter((i) => i.low && i.reorderLevel !== null)
      .map((i) => ({ id: i.id, name: i.name, unit: i.unit, onHand: i.onHand, reorderLevel: i.reorderLevel! }))
      .sort((a, b) => a.onHand / Math.max(1, a.reorderLevel) - b.onHand / Math.max(1, b.reorderLevel)),
    feedCost: period.months.map((month) => {
      const r = monthIn(period, month);
      const of = bought.filter((m) => m.date >= r.from && m.date <= r.to);
      const units = of.reduce((n, m) => n + m.quantity, 0);
      return {
        month,
        kobo: units ? Math.round(of.reduce((n, m) => n + m.quantity * m.unitCostKobo!, 0) / units) : null,
      };
    }),
  };
}
