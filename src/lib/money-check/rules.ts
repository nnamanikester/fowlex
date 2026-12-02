/**
 * The money check: places where the farm's records hold something that cost money with no
 * expense behind it, so spending doesn't add up. Each kind says what was found and how it's put
 * right; the fix records the expense it was missing.
 */
export const GAP_KINDS = [
  "opening",
  "gain",
  "short",
  "equipment",
  "chicks",
  "cocks",
  "paystack",
  "feed",
  "waiting",
] as const;
export type GapKind = (typeof GAP_KINDS)[number];

/** How a gap is put right: what the fix asks for. */
export type FixKind =
  /** Stock that was bought: how it was paid (and, when not known, what one cost). */
  | "purchase"
  /** Equipment, chicks: only how it was paid. */
  | "paid"
  /** A breeder flock's cocks: the price of one. */
  | "cocks"
  /** Money that left Paystack: what it was for. */
  | "paystack"
  /** Nothing to record here: it's looked at elsewhere, or marked as checked. */
  | "none";

export const GAP_HEADINGS: Record<GapKind, string> = {
  opening: "Opening stock with no spending",
  gain: "Counts that found more stock",
  short: "Stock used that was never bought",
  equipment: "Equipment with no spending",
  chicks: "Batches with no chicks expense",
  cocks: "Breeder cocks with no price",
  paystack: "Money out of Paystack with no expense",
  feed: "Feed logged as not from stock",
  waiting: "Spending waiting for approval",
};

export const GAP_HELP: Record<GapKind, string> = {
  opening: "Stock put on the books before it was recorded as bought. Say how it was paid.",
  gain: "A count found more than recorded. If it was bought, record it; if it was a miscount, mark it checked.",
  short: "More was used than the store ever had: the rest was bought and not recorded.",
  equipment: "Equipment added without its purchase. Say how it was paid.",
  chicks: "Chicks placed without their cost in spending.",
  cocks: "The cocks of a breeder flock were bought with the hens. Enter what one cost.",
  paystack: "Sent or charged in Paystack, outside Fowlex. Say what it was for.",
  feed: "Feed logged without choosing it from the store costs the batch nothing. Record the feed bought in Spend money, or mark it checked.",
  waiting: "These aren't in the totals until an owner approves them.",
};

export const FIX_OF: Record<GapKind, FixKind> = {
  opening: "purchase",
  gain: "purchase",
  short: "purchase",
  equipment: "paid",
  chicks: "paid",
  cocks: "cocks",
  paystack: "paystack",
  feed: "none",
  waiting: "none",
};

/** Kinds the owner can mark as fine as they are. */
export const CHECKABLE: readonly GapKind[] = ["gain", "short", "feed", "paystack", "equipment", "cocks"];

export type Gap = {
  /** Names the record and its state: `opening:<movement id>`, `feed:<batch id>:<kg>`. */
  key: string;
  kind: GapKind;
  title: string;
  detail: string;
  date: string | null;
  /** What it cost, when known (the fix records this much). */
  amountKobo: number | null;
  /** For a purchase: how many, and what one cost if known. */
  quantity?: number;
  unit?: string;
  unitCostKobo?: number | null;
  /** Where to see the record itself. */
  href: string | null;
};

export const PAID_WAYS = ["cash", "transfer", "pos", "later"] as const;
export type PaidWay = (typeof PAID_WAYS)[number];
export const PAID_WAY_LABELS: Record<PaidWay, string> = {
  cash: "Cash",
  transfer: "Transfer",
  pos: "POS",
  later: "Still owed",
};
