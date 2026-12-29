export type PaidBy = "cash" | "transfer" | "later";
export type Step = "what" | "birds" | "eggs" | "chicks" | "who" | "price" | "weight" | "paid" | "confirm";
/** Trays of eggs in stock, and the farm's usual price a tray (null before any egg sale). */
export type EggsOnHand = { trays: number; trayPriceKobo: number | null };
export const NO_EGGS: EggsOnHand = { trays: 0, trayPriceKobo: null };

export const WALK_IN = "walk-in";
export const PER_BIRD = "fowlex.sell.perBird";
export const PER_CHICK = "fowlex.sell.perChick";
export const WHO = "fowlex.sell.customer";
export const HOW = "fowlex.sell.paidBy";
export const QUICK = [1, 2, 5, 10, 20, 50];
export const QUICK_TRAYS = [1, 2, 5, 10];
export const QUICK_CHICKS = [50, 100, 200, 500];
export const WORDS: Record<PaidBy, string> = {
  cash: "paid in cash",
  transfer: "to be paid by transfer into an account Fowlex gives you next",
  later: "to be paid later",
};

export const NO_CUSTOMERS: { id: string; name: string; queued?: string }[] = [];
