// Safe for the browser: no model or database imports here.
import { CATEGORY_FOR_ITEM, type Line, lineTotal } from "./rules";
import type { Category as ItemCategory } from "@/lib/inventory/rules";

/**
 * Bulk buying: "₦10,000 of drugs and vaccines" recorded as one expense, then the things it bought
 * attached to it later with no price of their own (docs/flows.md). What the expense's bulk lines
 * come to is shared among them:
 *
 * - by each one's usual price (its last bought price, else its average cost) × the quantity
 *   attached, so dearer things carry more of it;
 * - equally, thing by thing, when any of them has no price at all (never bought, nothing to go by);
 * - each share rounded to the kobo, halves up, and whatever rounding leaves over or under goes to
 *   the largest share, so the shares always add up to the amount exactly.
 */
export type BulkShareOf = {
  quantity: number;
  /** Its usual price for one, in kobo; null (or 0) when nothing says what it costs. */
  priceKobo: number | null;
};

/** Half a kobo and up rounds up (amounts are never negative here). */
const halfUp = (x: number) => Math.floor(x + 0.5 + 1e-9);

/** Shares of `totalKobo`, one per line in the order given, that add up to it exactly. */
export function shareBulk(totalKobo: number, lines: BulkShareOf[]): number[] {
  if (!lines.length) return [];
  const priced = lines.every((l) => l.priceKobo !== null && l.priceKobo > 0 && l.quantity > 0);
  const weights = lines.map((l) => (priced ? l.priceKobo! * l.quantity : 1));
  const whole = weights.reduce((a, b) => a + b, 0);
  const shares = weights.map((w) => halfUp((totalKobo * w) / whole));
  const left = totalKobo - shares.reduce((a, b) => a + b, 0);
  if (left) {
    // The first of the largest takes what rounding left.
    const largest = shares.indexOf(Math.max(...shares));
    shares[largest] += left;
  }
  return shares;
}

/**
 * What an expense's bulk lines share: its amount less the lines with prices of their own and the
 * delivery. Nothing left (or less) means there's nothing to attach to.
 */
export function bulkPot(e: {
  amountKobo: number;
  deliveryKobo: number;
  lines: Pick<Line, "quantity" | "unitCostKobo" | "totalKobo" | "bulk">[];
}) {
  const priced = e.lines.filter((l) => !l.bulk).reduce((n, l) => n + lineTotal(l), 0);
  return e.amountKobo - e.deliveryKobo - priced;
}

/** Words in a category's name that say it's drugs and vaccines (a farm's own "Vet" category, say). */
const VET_WORDS = /vet|drug|medic|vaccin/i;

/**
 * Whether an expense looks like it paid for this kind of stock, so it's offered first: its category
 * is the one a purchase of that kind counts as (CATEGORY_FOR_ITEM: drugs and vaccines for
 * medication, vaccines and disinfectant; feed for feed…), a farm's own category named for it
 * ("Vet"), or it already bought stock of that kind.
 */
export function fitsItem(
  expense: { categoryKey: string; category: string; boughtKinds: string[] },
  itemCategory: ItemCategory,
) {
  const kind = CATEGORY_FOR_ITEM[itemCategory];
  return (
    expense.categoryKey === kind ||
    expense.boughtKinds.includes(kind) ||
    (kind === "medication" && VET_WORDS.test(expense.category))
  );
}
