import { type BatchInput } from "./kinds";

/** A breeder flock wants about one cock to ten hens; past twelve, fewer eggs are fertile. */
export const MATING = { hensPerCock: 10, most: 12 } as const;
/** Hens to each cock, to one decimal; null with no cocks left. */
export const hensPerCock = (hens: number, cocks: number) => (cocks > 0 ? Math.round((hens / cocks) * 10) / 10 : null);
/** Only a breeder flock's eggs are fertile: those are the only ones that can be set to hatch. */
export const canSetEggs = (b: Pick<BatchInput, "type" | "breeder">) => b.type === "layer" && b.breeder;

/** Live chicks that went into the house: delivered, less those dead on arrival. */
export const placedCount = (b: Pick<BatchInput, "delivered" | "deadOnArrival">) => b.delivered - b.deadOnArrival;
type Paid = Pick<BatchInput, "delivered" | "freeExtras"> & { bookedChicks?: number | null };
/**
 * Chicks paid for: those booked (and paid for) ahead, or else those delivered less the hatchery's
 * free extras. A booking's count is what was paid, whatever turns up.
 */
export const paidCount = (b: Paid) => b.bookedChicks ?? b.delivered - b.freeExtras;
/** What the chicks cost, in kobo. */
export const chickCostKobo = (
  b: Paid & Pick<BatchInput, "pricePerChickKobo"> & { cocks?: number | null; pricePerCockKobo?: number | null },
) => {
  // Cocks still being typed in (no number yet) cost nothing so far.
  const cocks = (b.cocks ?? 0) * (b.pricePerCockKobo ?? 0);
  return paidCount(b) * b.pricePerChickKobo + (Number.isFinite(cocks) ? cocks : 0);
};
/** Chicks paid for that the hatchery didn't hand over (0 when all came). */
export const shortfall = (b: Paid) => (b.bookedChicks ? Math.max(0, b.bookedChicks - (b.delivered - b.freeExtras)) : 0);
