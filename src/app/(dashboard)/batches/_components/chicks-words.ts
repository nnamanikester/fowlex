// Safe for the browser: Chicks go in and Book chicks' words and starting points (chicks-flow.tsx).
import { type BatchType, DEFAULTS, LAYER_DEFAULTS } from "@/lib/batches/rules";
import type { BatchView } from "@/lib/batches/service";

export type Hatchery = { id: string; name: string; chicks: boolean; payable?: boolean };
export type Mode = "place" | "book";
export type Paid = "paystack" | "transfer" | "cash" | "pos" | "later";
export type Step =
  "farm" | "type" | "house" | "count" | "breed" | "same" | "hatchery" | "price" | "pickup" | "paid" | "confirm";

export const OTHER = "other";
/** How the chicks were last paid for, kept on this phone to choose it next time. */
export const METHOD_KEY = "fowlex.chicks.method";
export const WORDS: Record<Paid, string> = {
  paystack: "paid now through Paystack",
  transfer: "paid by transfer",
  cash: "paid in cash",
  pos: "paid by POS",
  later: "still owed",
};
/** A batch's targets: the last batch of that kind's, else the usual. */
export const targetsOf = (type: BatchType, last: BatchView | null) => {
  const like = last?.type === type ? last : null;
  return {
    targetSellAgeDays: like?.targetSellAgeDays ?? DEFAULTS.targetSellAgeDays,
    targetWeightGrams: like?.targetWeightGrams ?? DEFAULTS.targetWeightGrams,
    pointOfLayAgeDays: like?.pointOfLayAgeDays ?? LAYER_DEFAULTS.pointOfLayAgeDays,
    layWeeks: like?.layWeeks ?? LAYER_DEFAULTS.layWeeks,
  };
};
