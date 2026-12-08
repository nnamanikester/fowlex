/**
 * How the batches are doing, side by side and all together as if they were one batch
 * (browser-safe). Money is optional: those who don't see money get the birds only.
 */
import { breakEven } from "./break-even";

/** One batch's numbers for the comparison. */
export type BatchLine = {
  id: string;
  code: string;
  houseName: string;
  phase: "planned" | "active" | "selling" | "closed";
  placedOn: string;
  ageDays: number;
  placed: number;
  liveBirds: number;
  /** Died and culled. */
  lost: number;
  sick: number;
  /** Died or culled, of those placed, in percent to one decimal; null before any are placed. */
  diedPct: number | null;
  /** Feed for a kg of bird (FCR); null until weighed with feed logged. */
  fcr: number | null;
  weightGrams: number | null;
  targetWeightGrams: number;
  /** Money, for those who see it. */
  money: {
    costKobo: number;
    salesKobo: number;
    profitKobo: number;
    /** Everything it has cost, over the chicks placed. */
    perChickKobo: number | null;
    /** The least a bird left can sell for to make back what isn't yet; null with none left. */
    breakEvenKobo: number | null;
    /** Sales have made back everything it cost. */
    covered: boolean;
  } | null;
};

export type Together = {
  batches: number;
  placed: number;
  liveBirds: number;
  lost: number;
  sick: number;
  diedPct: number | null;
  money: {
    costKobo: number;
    salesKobo: number;
    profitKobo: number;
    /** All the batches as one: everything spent over every chick placed. */
    perChickKobo: number | null;
    /** What's still to make back, over every bird left on the farm. */
    toCoverKobo: number;
    breakEvenKobo: number | null;
    covered: boolean;
  } | null;
};

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/** A batch's money line, from what it cost and sold for and the birds it has left. */
export function moneyLine(
  b: { placed: number; liveBirds: number; weightGrams: number | null },
  costKobo: number,
  salesKobo: number,
): NonNullable<BatchLine["money"]> {
  const even = breakEven({ costKobo, soldKobo: salesKobo, liveBirds: b.liveBirds, weightGrams: b.weightGrams });
  return {
    costKobo,
    salesKobo,
    profitKobo: salesKobo - costKobo,
    perChickKobo: b.placed > 0 && costKobo > 0 ? Math.round(costKobo / b.placed) : null,
    // With nothing spent recorded, there's nothing to make back: no price to aim for.
    breakEvenKobo: even.covered || costKobo === 0 ? null : even.perBirdKobo,
    covered: even.covered,
  };
}

/** The batches added up as if they were one batch: what each chick cost, and the price to break even. */
export function together(lines: BatchLine[]): Together {
  const placed = lines.reduce((n, b) => n + b.placed, 0);
  const liveBirds = lines.reduce((n, b) => n + b.liveBirds, 0);
  const lost = lines.reduce((n, b) => n + b.lost, 0);
  const sick = lines.reduce((n, b) => n + b.sick, 0);
  const priced = lines.filter((b) => b.money);
  let money: Together["money"] = null;
  if (lines.length && priced.length === lines.length) {
    const costKobo = priced.reduce((n, b) => n + b.money!.costKobo, 0);
    const salesKobo = priced.reduce((n, b) => n + b.money!.salesKobo, 0);
    const costedChicks = priced.filter((b) => b.money!.costKobo > 0).reduce((n, b) => n + b.placed, 0);
    const even = breakEven({ costKobo, soldKobo: salesKobo, liveBirds, weightGrams: null });
    money = {
      costKobo,
      salesKobo,
      profitKobo: salesKobo - costKobo,
      // Only batches with costs recorded: one with none would make every chick look cheaper.
      perChickKobo: costedChicks > 0 ? Math.round(costKobo / costedChicks) : null,
      toCoverKobo: even.toCoverKobo,
      breakEvenKobo: even.covered || costKobo === 0 ? null : even.perBirdKobo,
      covered: even.covered,
    };
  }
  return { batches: lines.length, placed, liveBirds, lost, sick, diedPct: pct(lost, placed), money };
}

/** Which way is better for a measure: fewer deaths and less feed and cost, more weight and profit. */
export const MEASURES = {
  diedPct: { lowerIsBetter: true, of: (b: BatchLine) => b.diedPct },
  fcr: { lowerIsBetter: true, of: (b: BatchLine) => b.fcr },
  weight: {
    lowerIsBetter: false,
    of: (b: BatchLine) => (b.weightGrams && b.targetWeightGrams ? b.weightGrams / b.targetWeightGrams : null),
  },
  perChick: { lowerIsBetter: true, of: (b: BatchLine) => b.money?.perChickKobo ?? null },
  profit: { lowerIsBetter: false, of: (b: BatchLine) => b.money?.profitKobo ?? null },
} as const;
export type Measure = keyof typeof MEASURES;

/**
 * The best and the worst batch on a measure, to point at in the list. Only with three or more
 * batches that have it, and only when they differ: with two, "best" and "worst" say nothing more
 * than the numbers do.
 */
export function bestAndWorst(lines: BatchLine[], measure: Measure): { best: string; worst: string } | null {
  const { lowerIsBetter, of } = MEASURES[measure];
  const known = lines.filter((b) => of(b) !== null);
  if (known.length < 3) return null;
  const sorted = [...known].sort((a, b) => (of(a)! - of(b)!) * (lowerIsBetter ? 1 : -1));
  if (of(sorted[0]) === of(sorted.at(-1)!)) return null;
  return { best: sorted[0].id, worst: sorted.at(-1)!.id };
}
