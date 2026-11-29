// Safe for the browser: no model or database imports here.
import type { PeriodRange } from "@/lib/analytics/period";

type Line = { birds: number; weightGrams: number; priceKobo: number; pricing: "perBird" | "perKg" };
type Order = {
  customerId: string;
  status: string;
  deliveryDate: string;
  deliveredOn: string | null;
  totalKobo: number;
  deliveryKobo: number;
  source: "farm" | "online";
  lines: Line[];
};

export const CHANNELS = ["farm", "online", "walkIn"] as const;
export type Channel = (typeof CHANNELS)[number];
export const CHANNEL_LABELS: Record<Channel, string> = { farm: "Farm", online: "Order page", walkIn: "Walk-in" };

export type SalesMonth = {
  month: string;
  birds: number;
  kobo: number;
  /** Naira a bird (delivery left out), and a kg on weighed lines priced by weight; null with none. */
  perBirdKobo: number | null;
  perKgKobo: number | null;
};

export type SalesInsights = {
  /** Delivered (or invoiced) in the period, by the day it was delivered, and the period before. */
  birds: number;
  kobo: number;
  orders: number;
  previousBirds: number;
  previousKobo: number;
  previousOrders: number;
  perBirdKobo: number | null;
  previousPerBirdKobo: number | null;
  months: SalesMonth[];
  /** Delivered in the period, by how the order came in. */
  channels: Record<Channel, { orders: number; birds: number; kobo: number }>;
  /** Booked and still to deliver, whatever their day. */
  pendingOrders: number;
  pendingBirds: number;
  pendingKobo: number;
};

const DELIVERED = new Set(["delivered", "invoiced"]);
/** The day the birds went: when it was delivered, or the day it was for. */
export const soldOn = (o: Pick<Order, "deliveredOn" | "deliveryDate">) => o.deliveredOn ?? o.deliveryDate;
export const orderBirds = (o: Pick<Order, "lines">) => o.lines.reduce((n, l) => n + l.birds, 0);
export const channelOf = (o: Pick<Order, "source" | "customerId">, walkIn: Set<string>): Channel =>
  o.source === "online" ? "online" : walkIn.has(o.customerId) ? "walkIn" : "farm";

function prices(orders: Order[]) {
  const birds = orders.reduce((n, o) => n + orderBirds(o), 0);
  const goods = orders.reduce((n, o) => n + o.totalKobo - o.deliveryKobo, 0);
  const weighed = orders.flatMap((o) => o.lines).filter((l) => l.pricing === "perKg" && l.weightGrams > 0);
  // A line's weight is all its birds together.
  const kg = weighed.reduce((n, l) => n + l.weightGrams / 1000, 0);
  const byKg = weighed.reduce((n, l) => n + (l.weightGrams * l.priceKobo) / 1000, 0);
  return {
    birds,
    perBirdKobo: birds ? Math.round(goods / birds) : null,
    perKgKobo: kg ? Math.round(byKg / kg) : null,
  };
}

/**
 * What the farm sold, for the Sales page: orders delivered (or invoiced) in the period by the day the
 * birds went. Birds sold this month are the birds on this month's delivered orders.
 */
export function salesInsights(orders: Order[], walkInIds: string[], period: PeriodRange): SalesInsights {
  const walkIn = new Set(walkInIds);
  const done = orders.filter((o) => DELIVERED.has(o.status));
  const inRange = (from: string, to: string) => done.filter((o) => soldOn(o) >= from && soldOn(o) <= to);
  const now = inRange(period.from, period.to);
  const before = inRange(period.previous.from, period.previous.to);
  const pending = orders.filter((o) => o.status === "pending");
  const kobo = (xs: Order[]) => xs.reduce((n, o) => n + o.totalKobo, 0);
  const channels = Object.fromEntries(
    CHANNELS.map((c) => {
      const of = now.filter((o) => channelOf(o, walkIn) === c);
      return [c, { orders: of.length, birds: of.reduce((n, o) => n + orderBirds(o), 0), kobo: kobo(of) }];
    }),
  ) as SalesInsights["channels"];
  const p = prices(now);
  return {
    birds: p.birds,
    kobo: kobo(now),
    orders: now.length,
    previousBirds: prices(before).birds,
    previousKobo: kobo(before),
    previousOrders: before.length,
    perBirdKobo: p.perBirdKobo,
    previousPerBirdKobo: prices(before).perBirdKobo,
    months: period.months.map((month) => {
      const of = now.filter((o) => soldOn(o).startsWith(month));
      const mp = prices(of);
      return { month, birds: mp.birds, kobo: kobo(of), perBirdKobo: mp.perBirdKobo, perKgKobo: mp.perKgKobo };
    }),
    channels,
    pendingOrders: pending.length,
    pendingBirds: pending.reduce((n, o) => n + orderBirds(o), 0),
    pendingKobo: kobo(pending),
  };
}
