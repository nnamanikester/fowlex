/**
 * The one price calculation: what a business pays for a plan, monthly or yearly, for its farms,
 * with its deal and VAT. Checkout, the billing page, renewals, invoices and the console all call
 * priceOf(), so they never disagree. Kept free of server imports: the billing page works the price
 * out as the owner chooses, with the same function the server charges with.
 *
 * Money is in kobo, whole numbers throughout. Rounding: each amount worked out from a rate (a
 * yearly extra farm, a percentage off, VAT) is rounded to the nearest kobo, halves up, once, where
 * it's worked out; totals are sums of those.
 */
import type { Interval } from "./status";

export type PricePlan = {
  name: string;
  monthlyKobo: number;
  yearlyKobo: number;
  /** Farms the price covers; null for unlimited. */
  farmsIncluded: number | null;
  /** Each farm beyond those; null when the plan can't add farms. */
  extraFarmKobo: number | null;
};

/** A deal agreed with one business (src/models/deal.ts): a fixed price, or a percentage off. */
export type PriceDeal = {
  kind: "fixed" | "percent";
  /** Kobo for a fixed price (for the interval); whole percent off for a percentage. */
  value: number;
  applies: "monthly" | "yearly" | "both";
};

/** VAT as Fowlex charges it (PlatformSettings). */
export type PriceSettings = { vatOn: boolean; vatRate: number };

export type PriceLine = { kind: "plan" | "extra" | "deal" | "vat"; label: string; amount: number };

export type Price = {
  interval: Interval;
  farms: number;
  extraFarmCount: number;
  /** The plan's own price for the interval. */
  planPrice: number;
  /** What the farms beyond those included add. */
  extraFarms: number;
  /** The plan and its extra farms, before any deal. */
  base: number;
  /** What the deal takes off (negative if a fixed price is above the base). */
  discount: number;
  afterDeal: number;
  vat: number;
  /** VAT's rate, in percent, as charged (0 when VAT is off). */
  vatRate: number;
  total: number;
  /** Each part, in order, for a breakdown: the plan, extra farms, the deal, VAT. */
  lines: PriceLine[];
};

/** Rounds to the nearest kobo, halves up. */
const kobo = (amount: number) => Math.floor(amount + 0.5);

/** Whether a deal counts for a price paid at this interval. */
export const dealApplies = (deal: PriceDeal | null | undefined, interval: Interval): deal is PriceDeal =>
  !!deal && (deal.applies === "both" || deal.applies === interval);

const naira = (k: number) =>
  `₦${(k / 100).toLocaleString("en-NG", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/** A deal in a few words: "20% off", "an agreed price of ₦500,000, yearly payments". */
export const dealText = (deal: PriceDeal) =>
  `${deal.kind === "percent" ? `${deal.value}% off` : `an agreed price of ${naira(deal.value)}`}${
    deal.applies === "both" ? "" : `, ${deal.applies} payments`
  }`;

/**
 * What a business pays for `plan` for one `interval`, for `farms` farms:
 *
 * - monthly: the plan's monthly price, plus each farm beyond those included at the extra-farm price;
 * - yearly: the plan's yearly price, plus each extra farm at twelve months of its price, with the
 *   same saving the plan's year has (yearly ÷ twelve months), so extras are discounted alike;
 * - a deal for this interval: a fixed price replaces the total so far, or a percentage comes off it;
 * - VAT, when on, on the price after the deal.
 */
export function priceOf({
  plan,
  interval,
  farms,
  deal = null,
  settings,
}: {
  plan: PricePlan;
  interval: Interval;
  farms: number;
  deal?: PriceDeal | null;
  settings: PriceSettings;
}): Price {
  const extraFarmCount =
    plan.farmsIncluded == null || plan.extraFarmKobo == null ? 0 : Math.max(0, farms - plan.farmsIncluded);
  const each = plan.extraFarmKobo ?? 0;
  const yearly = interval === "yearly";
  const planPrice = yearly ? plan.yearlyKobo : plan.monthlyKobo;
  const extraFarms = !extraFarmCount
    ? 0
    : !yearly
      ? extraFarmCount * each
      : plan.monthlyKobo > 0
        ? kobo((extraFarmCount * each * plan.yearlyKobo) / plan.monthlyKobo)
        : extraFarmCount * each * 12;
  const base = planPrice + extraFarms;

  const applies = dealApplies(deal, interval);
  const afterDeal = !applies ? base : deal.kind === "fixed" ? deal.value : base - kobo((base * deal.value) / 100);
  const discount = base - afterDeal;

  const vatRate = settings.vatOn ? settings.vatRate : 0;
  // The rate in hundredths of a percent, so 7.5% is worked in whole numbers.
  const vat = kobo((afterDeal * Math.round(vatRate * 100)) / 10_000);

  const lines: PriceLine[] = [{ kind: "plan", label: `${plan.name}, ${interval}`, amount: planPrice }];
  if (extraFarmCount)
    lines.push({
      kind: "extra",
      label: `${extraFarmCount} extra farm${extraFarmCount === 1 ? "" : "s"}`,
      amount: extraFarms,
    });
  if (applies)
    lines.push({
      kind: "deal",
      label: deal.kind === "percent" ? `Deal: ${deal.value}% off` : `Deal: agreed price of ${naira(deal.value)}`,
      amount: -discount,
    });
  if (vatRate) lines.push({ kind: "vat", label: `VAT (${vatRate}%)`, amount: vat });

  return {
    interval,
    farms,
    extraFarmCount,
    planPrice,
    extraFarms,
    base,
    discount,
    afterDeal,
    vat,
    vatRate,
    total: afterDeal + vat,
    lines,
  };
}
