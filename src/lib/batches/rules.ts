/**
 * Batch rules shared by the form and the server. Browser-safe: no models or database here.
 * Dates are Lagos calendar days ("YYYY-MM-DD"); money is kobo; weights are grams.
 */
import { addDays, isISODate } from "@/lib/dates";

export const BATCH_TYPES = ["broiler", "layer"] as const;
export type BatchType = (typeof BATCH_TYPES)[number];
export const BATCH_TYPE_LABELS: Record<BatchType, string> = { broiler: "Broilers", layer: "Layers" };
export const BATCH_STATUSES = ["active", "selling", "closed"] as const;

/** Breeds common on Nigerian farms, offered as suggestions; any name is allowed. */
export const BREEDS = ["Arbor Acres", "Cobb 500", "Ross 308", "Hubbard", "Marshall"];
export const LAYER_BREEDS = ["Isa Brown", "Lohmann Brown", "Hy-Line Brown", "Bovans Brown", "Shaver Brown"];

export const LIMITS = {
  chicks: 1_000_000,
  pricePerChickKobo: 10_000_000, // ₦100,000: beyond any real chick price.
  sellAgeDays: [21, 140],
  weightGrams: [500, 6000],
  ageAtPlacementDays: 30,
  daysAhead: 90,
  daysBack: 365,
  /** Layers start laying at 16 to 25 weeks old, and lay for 20 to 90 weeks. */
  pointOfLayAgeDays: [112, 175],
  layWeeks: [20, 90],
} as const;

export const DEFAULTS = { targetSellAgeDays: 42, targetWeightGrams: 2200 };
/** Point of lay at 18 weeks old; a year of laying. */
export const LAYER_DEFAULTS = { pointOfLayAgeDays: 126, layWeeks: 52 };

export type BatchInput = {
  /** Broilers grow to be sold as meat; layers grow to lay eggs. */
  type: BatchType;
  houseId: string;
  placedOn: string;
  breed: string;
  delivered: number;
  deadOnArrival: number;
  freeExtras: number;
  pricePerChickKobo: number;
  supplierName: string;
  /** The hatchery as a saved supplier; null when only its name is typed in. */
  supplierId?: string | null;
  ageAtPlacementDays: number;
  targetSellAgeDays: number;
  targetWeightGrams: number;
  /** Layers: the age they start laying, and for how many weeks. */
  pointOfLayAgeDays: number;
  layWeeks: number;
  /**
   * Layers kept with cocks so their eggs are fertile and can be set to hatch. `cocks` is the
   * cocks placed with the hens (0 for any other flock); `delivered` counts the hens.
   */
  breeder: boolean;
  cocks: number;
  /** What a cock cost: they're bought with the hens, so they go into the same expense. */
  pricePerCockKobo?: number;
  notes: string;
};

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

const toUTC = (d: string) => Date.parse(`${d}T00:00:00Z`);
/** Whole days from `from` to `to` (negative when `to` is earlier). */
export const daysBetween = (from: string, to: string) => Math.round((toUTC(to) - toUTC(from)) / 86_400_000);

/** The birds' age in days on `on`: Day 0 is placement day (plus any age they arrived with). Negative before placement. */
export const ageOn = (b: Pick<BatchInput, "placedOn" | "ageAtPlacementDays">, on: string) =>
  daysBetween(b.placedOn, on) + b.ageAtPlacementDays;

/** "Day 24 · Week 4": week 1 is days 0–6. */
export function formatAge(days: number) {
  return `Day ${days} · Week ${Math.floor(days / 7) + 1}`;
}

export type Phase = "planned" | "active" | "selling" | "closed";

/**
 * Where a batch is: booked (chicks not yet in the house) until they're picked up, or until its
 * placement day for one placed ahead; then as its status says.
 */
export function phaseOf(
  b: { status: (typeof BATCH_STATUSES)[number]; placedOn: string; pickedUp?: boolean },
  today: string,
): Phase {
  if (b.status === "closed") return "closed";
  if (b.pickedUp === false || b.placedOn > today) return "planned";
  return b.status;
}

export const PHASE_LABELS: Record<Phase, string> = {
  planned: "Booked",
  active: "Growing",
  selling: "Selling",
  closed: "Closed",
};

export type LayerStage = "rearing" | "laying" | "spent";
export const LAYER_STAGE_LABELS: Record<LayerStage, string> = {
  rearing: "Rearing",
  laying: "Laying",
  spent: "End of lay",
};
type Layer = Pick<BatchInput, "placedOn" | "ageAtPlacementDays" | "pointOfLayAgeDays" | "layWeeks">;
/** The day a layer batch reaches point of lay. */
export const pointOfLayOn = (b: Layer) => addDays(b.placedOn, b.pointOfLayAgeDays - b.ageAtPlacementDays);
/** The day its expected laying period ends: the hens are spent and sold. */
export const endOfLayOn = (b: Layer) => addDays(pointOfLayOn(b), b.layWeeks * 7);
/** Where a layer batch is: rearing to point of lay, laying, or past its laying period. */
export function layerStage(b: Layer, today: string): LayerStage {
  if (today < pointOfLayOn(b)) return "rearing";
  return today < endOfLayOn(b) ? "laying" : "spent";
}

/**
 * A layer batch's year at a glance: its stage, how far through it (0 to 1), and in words —
 * "4 weeks to point of lay", "Week 12 of 52 laying", "Laying period ended".
 */
export function layerTimeline(b: Layer, today: string) {
  const stage = layerStage(b, today);
  const weeks = (days: number) => Math.max(1, Math.ceil(days / 7));
  if (stage === "rearing") {
    const left = daysBetween(today, pointOfLayOn(b));
    const age = ageOn(b, today);
    return {
      stage,
      progress: Math.max(0, Math.min(1, age / b.pointOfLayAgeDays)),
      text: `${weeks(left)} week${weeks(left) === 1 ? "" : "s"} to point of lay`,
    };
  }
  if (stage === "laying") {
    const into = daysBetween(pointOfLayOn(b), today);
    return {
      stage,
      progress: Math.min(1, into / (b.layWeeks * 7)),
      text: `Week ${Math.floor(into / 7) + 1} of ${b.layWeeks} laying`,
    };
  }
  return { stage, progress: 1, text: "Laying period ended" };
}

/** What a batch's badge says: a laying flock's stage while it's on the farm, else its phase. */
export function stageLabel(b: Layer & { type: BatchType; phase: Phase }, today: string): string {
  if (b.type === "layer" && b.phase === "active") return LAYER_STAGE_LABELS[layerStage(b, today)];
  return PHASE_LABELS[b.phase];
}

/** The day the batch reaches its target sell age. */
export const targetDate = (b: Pick<BatchInput, "placedOn" | "ageAtPlacementDays" | "targetSellAgeDays">) =>
  addDays(b.placedOn, b.targetSellAgeDays - b.ageAtPlacementDays);

const int = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v);

/** Field → message for anything wrong; empty when fine. `today` is Lagos today. */
export function validateBatch(input: Partial<Record<keyof BatchInput, unknown>>, today: string) {
  const errors: Partial<Record<keyof BatchInput, string>> = {};
  const type = input.type ?? "broiler";
  if (!BATCH_TYPES.includes(type as BatchType)) errors.type = "Choose broilers or layers.";
  if (typeof input.houseId !== "string" || !input.houseId) errors.houseId = "Choose the house the chicks go into.";

  const placedOn = input.placedOn;
  if (typeof placedOn !== "string" || !isISODate(placedOn)) errors.placedOn = "Choose the day the chicks were placed.";
  else if (placedOn > addDays(today, LIMITS.daysAhead))
    errors.placedOn = `Use a date within ${LIMITS.daysAhead} days from today.`;
  else if (placedOn < addDays(today, -LIMITS.daysBack)) errors.placedOn = "Use a date within the last year.";

  const breed = typeof input.breed === "string" ? input.breed.trim() : "";
  if (!breed) errors.breed = "Enter the breed, like Arbor Acres.";
  else if (breed.length > 60) errors.breed = "Use at most 60 characters.";

  const { delivered, deadOnArrival, freeExtras } = input;
  if (!int(delivered) || delivered < 1) errors.delivered = "Enter how many chicks arrived, as a whole number.";
  else if (delivered > LIMITS.chicks) errors.delivered = `Use at most ${LIMITS.chicks.toLocaleString("en-NG")}.`;
  const deliveredOk = int(delivered) && delivered >= 1;
  if (!int(deadOnArrival) || deadOnArrival < 0) errors.deadOnArrival = "Enter 0 or more.";
  else if (deliveredOk && deadOnArrival >= delivered)
    errors.deadOnArrival = "At least one chick must be alive to place.";
  if (!int(freeExtras) || freeExtras < 0) errors.freeExtras = "Enter 0 or more.";
  else if (deliveredOk && freeExtras >= delivered)
    errors.freeExtras = "Free extras must be fewer than the chicks delivered.";

  const price = input.pricePerChickKobo;
  if (!int(price) || price < 0) errors.pricePerChickKobo = "Enter the price per chick (0 if they were free).";
  else if (price > LIMITS.pricePerChickKobo)
    errors.pricePerChickKobo = "That's more than any chick costs. Check the amount.";

  if (
    input.supplierId !== null &&
    input.supplierId !== undefined &&
    (typeof input.supplierId !== "string" || !/^[a-f\d]{24}$/i.test(input.supplierId))
  )
    errors.supplierId = "Choose the hatchery again.";
  if (typeof input.supplierName !== "string") errors.supplierName = "Enter text.";
  else if (input.supplierName.length > 80) errors.supplierName = "Use at most 80 characters.";

  const age = input.ageAtPlacementDays;
  if (!int(age) || age < 0 || age > LIMITS.ageAtPlacementDays)
    errors.ageAtPlacementDays = `Use 0 (day-old chicks) to ${LIMITS.ageAtPlacementDays} days.`;

  if (type === "layer") {
    const pol = input.pointOfLayAgeDays;
    const [minPol, maxPol] = LIMITS.pointOfLayAgeDays;
    if (!int(pol) || pol < minPol || pol > maxPol)
      errors.pointOfLayAgeDays = `Use ${minPol / 7} to ${maxPol / 7} weeks.`;
    const weeks = input.layWeeks;
    const [minW, maxW] = LIMITS.layWeeks;
    if (!int(weeks) || weeks < minW || weeks > maxW) errors.layWeeks = `Use ${minW} to ${maxW} weeks.`;
    if (input.breeder !== undefined && typeof input.breeder !== "boolean") errors.breeder = "Choose yes or no.";
    else if (input.breeder) {
      const cocks = input.cocks;
      if (!int(cocks) || cocks < 1) errors.cocks = "Enter how many cocks are with the hens.";
      else if (int(delivered) && cocks > delivered) errors.cocks = "There can't be more cocks than hens.";
      const price = input.pricePerCockKobo ?? 0;
      if (!int(price) || price < 0) errors.pricePerCockKobo = "Enter the price per cock (0 if they were free).";
      else if (price > LIMITS.pricePerChickKobo)
        errors.pricePerCockKobo = "That's more than any cock costs. Check the amount.";
    }
    if (typeof input.notes !== "string") errors.notes = "Enter text.";
    else if (input.notes.length > 500) errors.notes = "Use at most 500 characters.";
    return errors;
  }

  const sell = input.targetSellAgeDays;
  const [minSell, maxSell] = LIMITS.sellAgeDays;
  if (!int(sell) || sell < minSell || sell > maxSell) errors.targetSellAgeDays = `Use ${minSell} to ${maxSell} days.`;
  else if (int(age) && sell <= age) errors.targetSellAgeDays = "The sell age must be after the age at placement.";

  const weight = input.targetWeightGrams;
  const [minW, maxW] = LIMITS.weightGrams;
  if (!int(weight) || weight < minW || weight > maxW)
    errors.targetWeightGrams = `Use ${minW / 1000} to ${maxW / 1000} kg.`;

  if (typeof input.notes !== "string") errors.notes = "Enter text.";
  else if (input.notes.length > 500) errors.notes = "Use at most 500 characters.";
  return errors;
}
