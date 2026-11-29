/**
 * Where a growing batch is heading (browser-safe): the day it sells, the birds left by then, what
 * they'll weigh, what they'll bring in and what they'll still cost.
 *
 * - Sale day: when it reaches its target sell age (today, if that's passed and birds are left).
 * - Survival: the batch's own death rate so far (deaths and culls a bird a day) carried on to sale.
 * - Weight: the breed curve, scaled so it reaches the batch's target weight at its sell age, then
 *   moved by how this batch's latest weighing compares with that curve.
 * - Feed still needed: FCR × the weight still to gain × the birds that eat it (the average of the
 *   birds now and at sale). FCR is the batch's own once it's known, else a typical broiler's.
 * - Profit: income so far and to come, less costs so far, the feed still needed and the batch's
 *   daily share of the farm's shared costs for the days left.
 *
 * Money is kobo, weight grams, dates Lagos days.
 */
import { daysBetween } from "@/lib/batches/rules";
import { standardWeight, ROSS_308 } from "@/lib/batches/kpis";
import type { Pricing } from "@/lib/contracts/rules";
import { addDays } from "@/lib/dates";

/** A typical broiler's feed conversion to six weeks, until the batch has its own. */
export const TYPICAL_FCR = 1.7;

/** How far a weighing may move the curve: a mistyped weight can't project a 9 kg bird. */
const RATIO = [0.5, 1.5] as const;

export const PRICE_SOURCES = ["contract", "recent", "list"] as const;
export type PriceSource = (typeof PRICE_SOURCES)[number];
export const PRICE_SOURCE_LABELS: Record<PriceSource, string> = {
  contract: "Contract price",
  recent: "Average of the last 30 days' sales",
  list: "Your price list",
};

export type ProjectionPrice = { pricing: Pricing; priceKobo: number; source: PriceSource };

export type ProjectionInput = {
  placedOn: string;
  ageAtPlacementDays: number;
  targetSellAgeDays: number;
  targetWeightGrams: number;
  placed: number;
  liveBirds: number;
  /** Deaths and culls so far. */
  lost: number;
  /** The latest weighing, at its age. */
  weighed: { age: number; grams: number } | null;
  /** The batch's own FCR, when it's known. */
  fcr: number | null;
  /** Income and costs so far (direct and shared), as its profit and loss has them. */
  incomeKobo: number;
  costKobo: number;
  /** What a kg of feed costs now; null when the farm has bought none to price it from. */
  feedKoboPerKg: number | null;
  /** The batch's share of the farm's shared costs, a day. */
  sharedKoboPerDay: number;
  /** What it will sell at; null when there's no price to go on. */
  price: ProjectionPrice | null;
};

export type Projection = {
  saleOn: string;
  daysLeft: number;
  /** Birds expected at sale, and the share of today's birds that is (%). */
  birdsAtSale: number;
  survivalPct: number;
  /** Average weight now (estimated between weighings) and at sale. */
  weightNowGrams: number;
  weightAtSaleGrams: number;
  /** How the batch is growing against its curve: 1 is on target. */
  growthRatio: number;
  fcr: number;
  fcrKnown: boolean;
  /** What the birds left will sell for. */
  salesKobo: number;
  feedKg: number;
  feedKobo: number;
  sharedKobo: number;
  /** Everything still to spend: feed and shared costs. */
  costToComeKobo: number;
  /** Income and costs over the batch's whole life, so far and to come. */
  incomeKobo: number;
  costKobo: number;
  profitKobo: number;
  /** The price the sales are projected at. */
  price: ProjectionPrice | null;
  /** What can't be priced: no feed bought yet, no price to sell at. */
  missing: ("feed price" | "selling price")[];
};

const clamp = (x: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, x));

/** The breed curve's weight on a day of age, held at its last point past the end. */
const curve = (age: number) => standardWeight(clamp(age, [0, ROSS_308.at(-1)![0]]))!;

/** What the batch should weigh on a day of age: the curve, scaled to hit its target at its sell age. */
export function expectedWeight(b: Pick<ProjectionInput, "targetSellAgeDays" | "targetWeightGrams">, age: number) {
  return (curve(age) * b.targetWeightGrams) / curve(b.targetSellAgeDays);
}

export function projectBatch(b: ProjectionInput, today: string): Projection {
  const age = daysBetween(b.placedOn, today) + b.ageAtPlacementDays;
  const target = addDays(b.placedOn, b.targetSellAgeDays - b.ageAtPlacementDays);
  const saleOn = target > today ? target : today;
  const daysLeft = daysBetween(today, saleOn);
  const saleAge = age + daysLeft;

  // Deaths and culls a bird a day so far, carried on to sale.
  const daysIn = Math.max(1, age - b.ageAtPlacementDays);
  const dailyLoss = b.placed > 0 ? Math.min(1, b.lost / (b.placed * daysIn)) : 0;
  const survival = (1 - dailyLoss) ** daysLeft;
  const birdsAtSale = Math.round(b.liveBirds * survival);

  const growthRatio = b.weighed ? clamp(b.weighed.grams / expectedWeight(b, b.weighed.age), RATIO) : 1;
  const weightNowGrams = Math.round(expectedWeight(b, age) * growthRatio);
  const weightAtSaleGrams = Math.round(expectedWeight(b, saleAge) * growthRatio);

  const fcr = b.fcr ?? TYPICAL_FCR;
  const gainKg = Math.max(0, weightAtSaleGrams - weightNowGrams) / 1000;
  const feedKg = Math.round(fcr * gainKg * ((b.liveBirds + birdsAtSale) / 2) * 10) / 10;
  const feedKobo = b.feedKoboPerKg === null ? 0 : Math.round(feedKg * b.feedKoboPerKg);
  const sharedKobo = Math.round(b.sharedKoboPerDay * daysLeft);

  const salesKobo = !b.price
    ? 0
    : b.price.pricing === "perBird"
      ? birdsAtSale * b.price.priceKobo
      : Math.round((birdsAtSale * weightAtSaleGrams * b.price.priceKobo) / 1000);

  const costToComeKobo = feedKobo + sharedKobo;
  const incomeKobo = b.incomeKobo + salesKobo;
  const costKobo = b.costKobo + costToComeKobo;
  const missing: Projection["missing"] = [];
  if (b.feedKoboPerKg === null && feedKg > 0) missing.push("feed price");
  if (!b.price && birdsAtSale > 0) missing.push("selling price");
  return {
    saleOn,
    daysLeft,
    birdsAtSale,
    survivalPct: b.liveBirds ? Math.round(survival * 1000) / 10 : 0,
    weightNowGrams,
    weightAtSaleGrams,
    growthRatio: Math.round(growthRatio * 100) / 100,
    fcr,
    fcrKnown: b.fcr !== null,
    salesKobo,
    feedKg,
    feedKobo,
    sharedKobo,
    costToComeKobo,
    incomeKobo,
    costKobo,
    profitKobo: incomeKobo - costKobo,
    price: b.price,
    missing,
  };
}

type Priced = { pricing: Pricing; priceKobo: number };
/** A line sold: its birds, and their weight together (as on an order line). */
type SoldLine = Priced & { birds: number; weightGrams: number };

/**
 * The price to project sales at: the farm's running contracts (per kg when any are, their
 * average); else what birds sold for over the last 30 days (a kg, when they were weighed); else
 * the first price on the farm's list. Null with none of these.
 */
export function pickPrice(contracts: Priced[], recent: SoldLine[], list: Priced[]): ProjectionPrice | null {
  if (contracts.length) {
    const perKg = contracts.filter((c) => c.pricing === "perKg");
    const use = perKg.length ? perKg : contracts;
    return {
      pricing: use[0].pricing,
      priceKobo: Math.round(use.reduce((n, c) => n + c.priceKobo, 0) / use.length),
      source: "contract",
    };
  }
  const weighed = recent.filter((l) => l.weightGrams > 0 && l.birds > 0);
  if (weighed.length) {
    // A line's weight is all its birds together, as its amount is worked out.
    const kg = weighed.reduce((n, l) => n + l.weightGrams / 1000, 0);
    const kobo = weighed.reduce(
      (n, l) => n + (l.pricing === "perKg" ? (l.weightGrams * l.priceKobo) / 1000 : l.birds * l.priceKobo),
      0,
    );
    return { pricing: "perKg", priceKobo: Math.round(kobo / kg), source: "recent" };
  }
  const perBird = recent.filter((l) => l.pricing === "perBird" && l.birds > 0);
  if (perBird.length) {
    const birds = perBird.reduce((n, l) => n + l.birds, 0);
    const kobo = perBird.reduce((n, l) => n + l.birds * l.priceKobo, 0);
    return { pricing: "perBird", priceKobo: Math.round(kobo / birds), source: "recent" };
  }
  return list[0] ? { pricing: list[0].pricing, priceKobo: list[0].priceKobo, source: "list" } : null;
}
