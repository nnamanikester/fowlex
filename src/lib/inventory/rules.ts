// Safe for the browser: no model or database imports here (the model imports these, not the reverse).

/** What a stock item is. Equipment that lasts years is an asset (step 3.5), not stock. */
export const CATEGORIES = [
  "feed",
  "eggs",
  "medication",
  "vaccine",
  "chicks",
  "litter",
  "disinfectant",
  "fuel",
  "packaging",
  "equipment",
  "other",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  feed: "Feed",
  eggs: "Eggs",
  medication: "Drugs",
  vaccine: "Vaccines",
  chicks: "Chicks",
  litter: "Litter",
  disinfectant: "Disinfectant",
  fuel: "Fuel",
  packaging: "Packaging",
  equipment: "Small equipment",
  other: "Other",
};

/**
 * How a kind of item is used up (Phase 14). Nobody measures feed, shavings or charcoal as they use
 * them; they know what they bought and what's left:
 * - `counted`: feed, litter, fuel, disinfectant, packaging and other. The farm says what's left and
 *   Fowlex shares what was used across the batches that had birds. A farm that would rather log one
 *   every day can (`logDaily`), and a count then only corrects the difference.
 * - `batch`: drugs and vaccines, always for one batch, through its health record (the dose, the
 *   batch, the withdrawal days). Nothing about them is shared or guessed.
 * - `kept`: eggs and chicks (counted as they're laid, hatched and sold) and small equipment (not
 *   used up), as they always were.
 */
export const USES = ["counted", "batch", "kept"] as const;
export type Use = (typeof USES)[number];
export const USE_OF: Record<Category, Use> = {
  feed: "counted",
  litter: "counted",
  fuel: "counted",
  disinfectant: "counted",
  packaging: "counted",
  other: "counted",
  medication: "batch",
  vaccine: "batch",
  eggs: "kept",
  chicks: "kept",
  equipment: "kept",
};
/** Kinds whose use is counted and shared across batches, unless an item is logged every day. */
export const COUNTED_CATEGORIES = CATEGORIES.filter((c) => USE_OF[c] === "counted");

/**
 * How one item's use is recorded: `count` (what's left is counted, the use shared), `log` (a
 * counted kind the farm logs every day instead), `batch` (a drug or vaccine, through the health
 * record) or `kept` (eggs, chicks, equipment, as they are).
 */
export type Tracking = "count" | "log" | "batch" | "kept";
export function trackingOf(item: { category: Category; logDaily?: boolean | null }): Tracking {
  const use = USE_OF[item.category];
  return use === "counted" ? (item.logDaily ? "log" : "count") : use;
}
/** What the daily log asks about besides feed: items logged every day, and small equipment as before. */
export const askedInLog = (item: { category: Category; logDaily?: boolean | null }) =>
  item.category !== "feed" && (trackingOf(item) === "log" || item.category === "equipment");
/** Plain words for how an item is used up, for its page. */
export const TRACKING_WORDS: Record<Tracking, string> = {
  count: "Counted: say what's left when you count the store, and Fowlex shares what was used across the batches.",
  log: "Logged every day in the daily log.",
  batch: "Given to one batch at a time, through its health record.",
  kept: "Counted as it comes in and goes out.",
};

/** How an item is counted. */
export const UNITS = ["bag", "kg", "litre", "vial", "bottle", "sachet", "carton", "piece", "bird", "tray"] as const;
export type Unit = (typeof UNITS)[number];

export type ItemInput = {
  name: string;
  category: Category;
  unit: Unit;
  /** Kilograms in one unit, for feed counted in bags: logs record feed in kg. */
  unitKg: number | null;
  /** Alert when stock falls below this many units; null for no alert. */
  reorderLevel: number | null;
  notes: string;
  /**
   * Drugs and vaccines: days after a dose before birds can go for meat (from the label), so
   * whoever gives it never has to. Null when not known; only for drugs and vaccines.
   */
  withdrawalDays?: number | null;
  /**
   * A counted kind (feed, litter, fuel…) the farm logs every day instead of counting what's left.
   * False for anything else; leave it out on an edit to keep what it was.
   */
  logDaily?: boolean;
};

/** Kinds of item that can carry a withdrawal period. */
export const WITHDRAWAL_CATEGORIES: readonly Category[] = ["medication", "vaccine"];

/** Items most broiler farms keep, one tap to add. */
export const COMMON_ITEMS: ItemInput[] = [
  { name: "Starter feed", category: "feed", unit: "bag", unitKg: 25, reorderLevel: 10, notes: "" },
  { name: "Grower feed", category: "feed", unit: "bag", unitKg: 25, reorderLevel: 10, notes: "" },
  { name: "Finisher feed", category: "feed", unit: "bag", unitKg: 25, reorderLevel: 10, notes: "" },
  { name: "Wood shavings", category: "litter", unit: "bag", unitKg: null, reorderLevel: 5, notes: "" },
  { name: "Diesel", category: "fuel", unit: "litre", unitKg: null, reorderLevel: 50, notes: "" },
  { name: "Disinfectant", category: "disinfectant", unit: "litre", unitKg: null, reorderLevel: 2, notes: "" },
  { name: "Multivitamin", category: "medication", unit: "sachet", unitKg: null, reorderLevel: 5, notes: "" },
];

export const LIMITS = { name: 60, notes: 500, units: 10_000_000, unitKg: 1000 };

/** "  Starter   feed " → "Starter feed". */
export const tidyName = (name: string) => name.trim().replace(/\s+/g, " ");
/** The name as uniqueness sees it: "Starter Feed" and "starter  feed" are the same item. */
export const nameKey = (name: string) => tidyName(name).toLowerCase();

const plural: Partial<Record<Unit, string>> = { bird: "birds", kg: "kg" };
/** The unit counted in: "bags", "kg". */
export const unitsOf = (unit: Unit) => plural[unit] ?? `${unit}s`;
/** "1 bag", "3.5 bags", "20 kg", "1 litre". */
export function quantity(n: number, unit: Unit) {
  const value = Math.round(n * 100) / 100;
  const word = Math.abs(value) === 1 ? unit : (plural[unit] ?? `${unit}s`);
  return `${value.toLocaleString("en-NG")} ${word}`;
}

/** Field → message for anything wrong; empty when fine. */
export function validateItem(v: Partial<Record<keyof ItemInput, unknown>>) {
  const errors: Partial<Record<keyof ItemInput, string>> = {};
  const name = typeof v.name === "string" ? tidyName(v.name) : "";
  if (!name) errors.name = "Name the item, like Starter feed.";
  else if (name.length > LIMITS.name) errors.name = `Use at most ${LIMITS.name} characters.`;
  if (!CATEGORIES.includes(v.category as Category)) errors.category = "Choose what kind of item it is.";
  if (!UNITS.includes(v.unit as Unit)) errors.unit = "Choose how it's counted.";
  if (v.unitKg !== null && v.unitKg !== undefined) {
    if (typeof v.unitKg !== "number" || !(v.unitKg > 0) || v.unitKg > LIMITS.unitKg)
      errors.unitKg = "Enter the kg in one unit, like 25 for a 25 kg bag.";
  } else if (v.category === "feed" && v.unit !== "kg")
    errors.unitKg = "Enter the kg in one unit, so daily feed in kg can come off stock.";
  if (v.reorderLevel !== null && v.reorderLevel !== undefined) {
    if (typeof v.reorderLevel !== "number" || !(v.reorderLevel >= 0) || v.reorderLevel > LIMITS.units)
      errors.reorderLevel = "Enter how low stock can go before you reorder, or leave it empty.";
  }
  const w = v.withdrawalDays;
  if (w !== null && w !== undefined) {
    if (!WITHDRAWAL_CATEGORIES.includes(v.category as Category))
      errors.withdrawalDays = "Only drugs and vaccines have a withdrawal period.";
    else if (typeof w !== "number" || !Number.isInteger(w) || w < 0 || w > 90)
      errors.withdrawalDays = "Enter the days from the label, 0 to 90, or leave it empty.";
  }
  if (v.logDaily !== undefined) {
    if (typeof v.logDaily !== "boolean") errors.logDaily = "Choose whether it's counted or logged every day.";
    else if (v.logDaily && USE_OF[v.category as Category] !== "counted")
      errors.logDaily =
        USE_OF[v.category as Category] === "batch"
          ? "Drugs and vaccines are given through a batch's health record, not the daily log."
          : "Only feed, litter, fuel, disinfectant, packaging and other things can be logged every day.";
  }
  if (typeof v.notes !== "string") errors.notes = "Enter text.";
  else if (v.notes.length > LIMITS.notes) errors.notes = `Keep it under ${LIMITS.notes} characters.`;
  return errors;
}
