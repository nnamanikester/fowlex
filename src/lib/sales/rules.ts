// Safe for the browser: no model or database imports here.
import { isISODate } from "@/lib/dates";
import { PRICINGS, type Pricing } from "@/lib/contracts/rules";

/** Booked, then delivered (the birds leave the batch), then on an invoice; or called off. */
export const ORDER_STATUSES = ["pending", "delivered", "invoiced", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * The Sales list's columns the database can order every order by: its number, the day the birds
 * went (delivered, else booked for), its total and its status (in the order an order moves).
 * The customer's name isn't on the order, and birds and channel are worked out: those don't sort.
 */
export const ORDER_SORTS = ["number", "date", "total", "status"] as const;
export type OrderSort = (typeof ORDER_SORTS)[number];
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: "To deliver",
  delivered: "Delivered",
  invoiced: "Invoiced",
  cancelled: "Cancelled",
};
export const ORDER_TONE = { pending: "warning", delivered: "info", invoiced: "success", cancelled: "neutral" } as const;

/** Birds from one batch: how many, their total live weight (once weighed), and the price. */
export type OrderLine = {
  batchId: string;
  birds: number;
  /** Their weight: as weighed, or (not `weighed`) the batch's estimate for a per-kg line. */
  weightGrams: number;
  priceKobo: number;
  pricing: Pricing;
  /** False when the weight is the batch's estimate, not a weighing: it can be weighed later. */
  weighed?: boolean;
};

/** Eggs on an order: whole trays of 30, at a price a tray. */
export type EggLine = { trays: number; priceKobo: number };
/** Day-old chicks the farm hatched, at a price a chick. */
export type ChickLine = { chicks: number; priceKobo: number };

export type OrderInput = {
  customerId: string;
  deliveryDate: string;
  lines: OrderLine[];
  /** Eggs sold with (or instead of) birds. */
  eggLines: EggLine[];
  /** Day-old chicks from the farm's hatchery. */
  chickLines?: ChickLine[];
  /** What the customer pays for delivery, in kobo. */
  deliveryKobo: number;
  notes: string;
};

export const LIMITS = { birds: 1_000_000, grams: 1_000_000_000, kobo: 10_000_000_00, lines: 20, notes: 500 };

/** A line's amount: birds × price, or kg × price (to the kobo, from grams). */
export const lineAmount = (l: Pick<OrderLine, "birds" | "weightGrams" | "priceKobo" | "pricing">) =>
  l.pricing === "perBird" ? l.birds * l.priceKobo : Math.round((l.weightGrams * l.priceKobo) / 1000);

export const orderTotal = (o: {
  lines: OrderLine[];
  eggLines?: EggLine[];
  chickLines?: ChickLine[];
  deliveryKobo: number;
}) =>
  o.lines.reduce((sum, l) => sum + lineAmount(l), 0) +
  (o.eggLines ?? []).reduce((sum, l) => sum + l.trays * l.priceKobo, 0) +
  (o.chickLines ?? []).reduce((sum, l) => sum + l.chicks * l.priceKobo, 0) +
  o.deliveryKobo;
/** What an order takes off the farm: "200 birds", "50 trays of eggs", "300 day-old chicks", or several. */
export function orderGoods(o: { lines: Pick<OrderLine, "birds">[]; eggLines?: EggLine[]; chickLines?: ChickLine[] }) {
  const birds = o.lines.reduce((n, l) => n + l.birds, 0);
  const trays = orderTrays(o);
  const chicks = orderChicks(o);
  const parts = [
    birds || (!trays && !chicks) ? `${birds.toLocaleString("en-NG")} birds` : "",
    trays ? `${trays.toLocaleString("en-NG")} tray${trays === 1 ? "" : "s"} of eggs` : "",
    chicks ? `${chicks.toLocaleString("en-NG")} day-old chick${chicks === 1 ? "" : "s"}` : "",
  ].filter(Boolean);
  return parts.join(" and ");
}
/** Day-old chicks on an order. */
export const orderChicks = (o: { chickLines?: ChickLine[] }) => (o.chickLines ?? []).reduce((n, l) => n + l.chicks, 0);
/** Trays of eggs on an order. */
export const orderTrays = (o: { eggLines?: EggLine[] }) => (o.eggLines ?? []).reduce((n, l) => n + l.trays, 0);

/** "1.5 kg" from grams, to one decimal place. */
export const kg = (grams: number) => `${(Math.round(grams / 100) / 10).toLocaleString("en-NG")} kg`;

/**
 * Checks an order. Weighing is never required: a per-kg line left at zero is priced on its
 * batch's estimated weight.
 */
export function validateOrder(v: Partial<Record<keyof OrderInput, unknown>>) {
  const errors: Partial<
    Record<
      | keyof OrderInput
      | `lines.${number}.${keyof OrderLine}`
      | `eggLines.${number}.${keyof EggLine}`
      | `chickLines.${number}.${keyof ChickLine}`,
      string
    >
  > = {};
  if (typeof v.customerId !== "string" || !/^[a-f\d]{24}$/i.test(v.customerId))
    errors.customerId = "Choose the customer.";
  if (typeof v.deliveryDate !== "string" || !isISODate(v.deliveryDate))
    errors.deliveryDate = "Choose the delivery day.";
  const d = v.deliveryKobo;
  if (typeof d !== "number" || !Number.isInteger(d) || d < 0 || d > LIMITS.kobo)
    errors.deliveryKobo = "Enter the delivery charge, or 0.";
  if (typeof v.notes !== "string" || v.notes.length > LIMITS.notes)
    errors.notes = `Keep it under ${LIMITS.notes} characters.`;
  const eggs = v.eggLines ?? [];
  if (!Array.isArray(eggs) || eggs.length > LIMITS.lines) errors.eggLines = `At most ${LIMITS.lines} lines of eggs.`;
  else
    (eggs as Partial<Record<keyof EggLine, unknown>>[]).forEach((l, i) => {
      const t = l?.trays;
      if (typeof t !== "number" || !Number.isInteger(t) || t < 1 || t > LIMITS.birds)
        errors[`eggLines.${i}.trays`] = "Enter how many trays, as a whole number.";
      const p = l?.priceKobo;
      if (typeof p !== "number" || !Number.isInteger(p) || p < 1 || p > LIMITS.kobo)
        errors[`eggLines.${i}.priceKobo`] = "Enter the price a tray.";
    });
  const chicks = v.chickLines ?? [];
  if (!Array.isArray(chicks) || chicks.length > LIMITS.lines)
    errors.chickLines = `At most ${LIMITS.lines} lines of chicks.`;
  else
    (chicks as Partial<Record<keyof ChickLine, unknown>>[]).forEach((l, i) => {
      const c = l?.chicks;
      if (typeof c !== "number" || !Number.isInteger(c) || c < 1 || c > LIMITS.birds)
        errors[`chickLines.${i}.chicks`] = "Enter how many chicks, as a whole number.";
      const p = l?.priceKobo;
      if (typeof p !== "number" || !Number.isInteger(p) || p < 1 || p > LIMITS.kobo)
        errors[`chickLines.${i}.priceKobo`] = "Enter the price a chick.";
    });
  const hasEggs = Array.isArray(eggs) && eggs.length > 0;
  const hasChicks = Array.isArray(chicks) && chicks.length > 0;
  if (!Array.isArray(v.lines) || (v.lines.length === 0 && !hasEggs && !hasChicks))
    errors.lines = "Add the birds (which batch and how many), eggs or day-old chicks.";
  else if (v.lines.length > LIMITS.lines) errors.lines = `At most ${LIMITS.lines} lines.`;
  else
    (v.lines as Partial<Record<keyof OrderLine, unknown>>[]).forEach((l, i) => {
      if (typeof l?.batchId !== "string" || !/^[a-f\d]{24}$/i.test(l.batchId))
        errors[`lines.${i}.batchId`] = "Choose the batch.";
      const birds = l?.birds;
      if (typeof birds !== "number" || !Number.isInteger(birds) || birds < 1 || birds > LIMITS.birds)
        errors[`lines.${i}.birds`] = "Enter how many birds.";
      const g = l?.weightGrams;
      if (typeof g !== "number" || !Number.isInteger(g) || g < 0 || g > LIMITS.grams)
        errors[`lines.${i}.weightGrams`] = "Enter their total weight in kg, or leave it empty.";
      if (!PRICINGS.includes(l?.pricing as Pricing)) errors[`lines.${i}.pricing`] = "Choose per kg or per bird.";
      const p = l?.priceKobo;
      if (typeof p !== "number" || !Number.isInteger(p) || p < 1 || p > LIMITS.kobo)
        errors[`lines.${i}.priceKobo`] = "Enter the price.";
    });
  return errors;
}
