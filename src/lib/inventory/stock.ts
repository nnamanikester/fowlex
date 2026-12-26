/**
 * Stock on hand and what it's worth, replayed from an item's movements (browser-safe). Nothing
 * here is stored, so it can't drift from the movements.
 *
 * Weighted average cost: a purchase (or opening stock, or a count that finds more) adds its units
 * at its own cost; anything taken out (usage, a count that finds less) leaves at the average cost
 * of what was there at the time. Stock can go below zero when usage is logged before the purchase
 * is (or for something never bought through Fowlex): those units are costed at the last average,
 * and the item is flagged as used and not bought until the purchase is recorded. A purchase dated
 * on or before the day it went short costs that usage properly.
 */
/**
 * Laid: eggs a layer flock's log adds. Sold: eggs (or anything) delivered on a sales order. Set:
 * eggs put in an incubator to hatch. Clear: infertile eggs taken out at candling, back to sell.
 * Hatched: day-old chicks from the farm's own incubators. Transfer: stock moved to or from another
 * farm of the business at the average cost it left at, so it's never spending or usage.
 */
export const MOVEMENT_TYPES = [
  "opening",
  "purchase",
  "usage",
  "adjustment",
  "laid",
  "sold",
  "set",
  "clear",
  "hatched",
  "transfer",
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export const MOVEMENT_LABELS: Record<MovementType, string> = {
  opening: "Opening stock",
  purchase: "Bought",
  usage: "Used",
  adjustment: "Stock count",
  laid: "Laid",
  sold: "Sold",
  set: "Set to hatch",
  clear: "Clears back",
  hatched: "Hatched",
  transfer: "Moved",
};

export type Movement = {
  id: string;
  type: MovementType;
  date: string;
  /** Units in (positive) or out (negative). */
  quantity: number;
  /** For units coming in: what one cost, in kobo. Ignored for units going out. */
  unitCostKobo: number | null;
  /**
   * For units coming in: what they cost in all, when that was given whole (a total, or a share of
   * a bulk purchase) and isn't exactly quantity × unit cost. Null works it out from the unit cost.
   */
  costKobo?: number | null;
  /** Orders movements made on the same day. */
  createdAt: string;
};

export type LedgerRow<M extends Movement = Movement> = M & {
  /** What these units cost (in), or were costed at (out), in kobo. Negative going out. */
  valueKobo: number;
  balance: number;
  balanceValueKobo: number;
};

export type StockLevel = {
  onHand: number;
  valueKobo: number;
  avgCostKobo: number | null;
  /** Below zero (used and never bought): the day it went short. Null when it isn't. */
  shortSince: string | null;
};

const round = (x: number) => Math.round(x * 1000) / 1000;

/** Every movement in order, with its cost and the running balance. */
export function ledger<M extends Movement>(movements: M[]): { rows: LedgerRow<M>[]; level: StockLevel } {
  // By day; within a day, what came in before what went out (stock bought that day was there to
  // use, whenever it was entered), then in the order recorded.
  const sorted = [...movements].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      Number(a.quantity < 0) - Number(b.quantity < 0) ||
      a.createdAt.localeCompare(b.createdAt),
  );
  let onHand = 0;
  let value = 0;
  let avg: number | null = null;
  let shortSince: string | null = null;
  const rows = sorted.map((m) => {
    let moved: number;
    if (m.quantity >= 0) {
      // In at its own cost; a count that finds more, with no cost given, comes in at the average.
      const unit = m.unitCostKobo ?? avg ?? 0;
      moved = m.unitCostKobo !== null && m.costKobo != null ? m.costKobo : Math.round(m.quantity * unit);
    } else {
      moved = -Math.round(-m.quantity * (avg ?? 0));
    }
    const before = onHand;
    onHand = round(onHand + m.quantity);
    if (onHand < 0 && before >= 0) shortSince = m.date;
    else if (onHand >= 0) shortSince = null;
    value += moved;
    if (onHand > 0) avg = value / onHand;
    else if (onHand === 0) value = 0;
    return { ...m, valueKobo: moved, balance: onHand, balanceValueKobo: Math.max(0, Math.round(value)) };
  });
  return {
    rows,
    level: {
      onHand,
      valueKobo: onHand > 0 ? Math.round(value) : 0,
      avgCostKobo: avg === null ? null : Math.round(avg),
      shortSince,
    },
  };
}

/** Is stock at or under its reorder level? */
export const isLow = (onHand: number, reorderLevel: number | null) => reorderLevel !== null && onHand <= reorderLevel;
