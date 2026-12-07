/**
 * The what-if planner (browser-safe): what a batch makes, and what the farm makes a month, from a
 * handful of numbers someone can move: chick price, feed price, death rate, selling price and
 * how many batches a month.
 *
 *   birds sold   = chicks × (1 − death rate)
 *   kg sold      = birds sold × weight at sale
 *   feed         = FCR × kg sold, at the bag price ÷ kg in a bag
 *   batch profit = kg sold × price a kg − chicks × chick price − feed − other costs a chick
 *   a month      = batches a month × batch profit − the farm's shared costs a month
 *
 * Money is kobo, weight grams. FCR counts the feed the birds that are sold ate; birds that die
 * early eat little, so it's left out.
 */
export const BAG_KG = 25;
import { decimalComma } from "@/lib/money";

export type PlanInput = {
  chicksPerBatch: number;
  chickKobo: number;
  /** A 25 kg bag. */
  feedBagKobo: number;
  /** Deaths and culls, % of chicks placed. */
  deathPct: number;
  priceKoboPerKg: number;
  weightGrams: number;
  fcr: number;
  batchesPerMonth: number;
  /** Drugs, vaccines, labour and the rest charged to a batch, a chick placed. */
  otherKoboPerChick: number;
  /** Rent, power, salaried staff, depreciation: the farm's shared costs a month. */
  sharedKoboPerMonth: number;
};

/** The numbers the sliders move, with their ranges and steps. */
export const LEVERS = {
  chickKobo: { label: "Chick price", min: 10_000, max: 300_000, step: 1_000 },
  feedBagKobo: { label: "Feed price, a 25 kg bag", min: 500_000, max: 4_000_000, step: 10_000 },
  deathPct: { label: "Death rate", min: 0, max: 30, step: 0.5 },
  priceKoboPerKg: { label: "Selling price, a kg", min: 100_000, max: 1_000_000, step: 5_000 },
  batchesPerMonth: { label: "Batches a month", min: 0, max: 8, step: 0.5 },
} as const satisfies Partial<Record<keyof PlanInput, { label: string; min: number; max: number; step: number }>>;
export type Lever = keyof typeof LEVERS;

export type Plan = {
  birdsSold: number;
  kgSold: number;
  revenueKobo: number;
  chicksKobo: number;
  feedKg: number;
  feedKobo: number;
  otherKobo: number;
  batchProfitKobo: number;
  /** A month: every batch's profit less the shared costs. */
  monthRevenueKobo: number;
  monthCostKobo: number;
  monthProfitKobo: number;
  /** The selling price a kg at which a month just breaks even; null with nothing sold. */
  breakEvenKoboPerKg: number | null;
};

export function plan(p: PlanInput): Plan {
  const birdsSold = p.chicksPerBatch * (1 - p.deathPct / 100);
  const kgSold = (birdsSold * p.weightGrams) / 1000;
  const revenueKobo = Math.round(kgSold * p.priceKoboPerKg);
  const chicksKobo = Math.round(p.chicksPerBatch * p.chickKobo);
  const feedKg = p.fcr * kgSold;
  const feedKobo = Math.round((feedKg * p.feedBagKobo) / BAG_KG);
  const otherKobo = Math.round(p.chicksPerBatch * p.otherKoboPerChick);
  const batchCost = chicksKobo + feedKobo + otherKobo;
  const batchProfitKobo = revenueKobo - batchCost;
  const monthRevenueKobo = Math.round(p.batchesPerMonth * revenueKobo);
  const monthCostKobo = Math.round(p.batchesPerMonth * batchCost + p.sharedKoboPerMonth);
  const kgAMonth = p.batchesPerMonth * kgSold;
  return {
    birdsSold: Math.round(birdsSold),
    kgSold: Math.round(kgSold * 10) / 10,
    revenueKobo,
    chicksKobo,
    feedKg: Math.round(feedKg),
    feedKobo,
    otherKobo,
    batchProfitKobo,
    monthRevenueKobo,
    monthCostKobo,
    monthProfitKobo: monthRevenueKobo - monthCostKobo,
    breakEvenKoboPerKg: kgAMonth > 0 ? Math.ceil(monthCostKobo / kgAMonth) : null,
  };
}

/**
 * Profit to date carried on month by month at the plan's monthly profit, for `months` months from
 * `first`; and the first month it's back above nothing. "now" when it already is; null when it
 * never gets there in that time.
 */
export function cumulative(startKobo: number, monthProfitKobo: number, months: string[]) {
  const points = months.map((month, i) => ({ month, kobo: startKobo + monthProfitKobo * (i + 1) }));
  const breakEven = startKobo >= 0 ? "now" : (points.find((p) => p.kobo >= 0)?.month ?? null);
  return { points, breakEven };
}

/** The most a typed value may be: money up to ₦1 trillion, a death rate up to 100%. */
const TYPED_MAX: Record<Lever, number> = {
  chickKobo: 100_000_000_000_000,
  feedBagKobo: 100_000_000_000_000,
  deathPct: 100,
  priceKoboPerKg: 100_000_000_000_000,
  batchesPerMonth: 100,
};

/** The levers that are money, in kobo, typed in naira. */
export const isMoney = (lever: Lever) => lever === "chickKobo" || lever === "feedBagKobo" || lever === "priceKoboPerKg";

/** A lever's value as it's typed: naira for money ("18,500" or "₦18,500.50"), plain numbers otherwise. */
export const leverText = (lever: Lever, v: number) => String(isMoney(lever) ? v / 100 : v);

/**
 * What someone typed for a lever, in the lever's own units (kobo for money), or null when it isn't
 * a number from nothing up to the lever's most. ₦, commas, % and spaces are ignored.
 */
export function readLever(lever: Lever, typed: string): number | null {
  const raw = typed.replace(/[₦%\s]/g, "");
  // Money: commas group thousands, or end in the decimal point ("18500,50"); other levers are small
  // numbers, where a comma is always the decimal point (a European phone keyboard).
  const cleaned = isMoney(lever) ? decimalComma(raw).replace(/,/g, "") : raw.replace(/,/g, ".");
  if (!/^\d*\.?\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  const v = isMoney(lever) ? Math.round(n * 100) : Math.round(n * 10) / 10;
  return v <= TYPED_MAX[lever] ? v : null;
}
