import "server-only";

import { listItems } from "./items";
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
  /** Kg used a day, on average, over the last seven days. */
  dailyKg: number;
  daysLeft: number | null;
};

export type InventoryAnalytics = {
  /** What everything in stock is worth now, and at the period's start. */
  valueKobo: number;
  startValueKobo: number;
  /** Stock's worth at the end of each month (today for this one). */
  values: { month: string; kobo: number }[];
  /** Feed in stock, used a day over the last seven days, and the days that lasts. */
  feedKg: number;
  dailyKg: number;
  daysLeft: number | null;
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
    { itemId: 1, type: 1, date: 1, quantity: 1, unitCostKobo: 1, costKobo: 1, createdAt: 1 },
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
  const usedKg = (itemId: string, from: string, to: string) => {
    const unitKg = feeds.find((f) => f.id === itemId)?.unitKg ?? 0;
    return byItem
      .get(itemId)!
      .filter((m) => m.quantity < 0 && m.type === "usage" && m.date >= from && m.date <= to)
      .reduce((n, m) => n + -m.quantity * unitKg, 0);
  };
  const feedRows = feeds.map((f): FeedItem => {
    const kg = f.onHand * (f.unitKg ?? 0);
    const daily = usedKg(f.id, since, today) / USE_DAYS;
    return {
      id: f.id,
      name: f.name,
      unit: f.unit,
      onHand: f.onHand,
      kg: round1(kg),
      dailyKg: round1(daily),
      daysLeft: daily > 0 ? round1(kg / daily) : null,
    };
  });
  const feedKg = feeds.reduce((n, f) => n + f.onHand * (f.unitKg ?? 0), 0);
  const dailyKg = feeds.reduce((n, f) => n + usedKg(f.id, since, today), 0) / USE_DAYS;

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
    dailyKg: round1(dailyKg),
    daysLeft: dailyKg > 0 ? round1(feedKg / dailyKg) : null,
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
