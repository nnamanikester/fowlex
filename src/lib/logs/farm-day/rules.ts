/**
 * The farm's day (Phase 20): what a farm says once a day, for every batch with birds. Browser-safe,
 * shared by the log's screens and the server. A batch not named is fine: nothing died, nothing to
 * say. Dates are the farm's calendar days.
 */

/** Where the farm's day is saved: POST to save (or, with `version`, to change it), GET `?date=` to open it. */
export const FARM_DAYS = "/api/logs/day";

/** What was said about one batch: only batches with something to say are named. */
export type FarmDayBatch = {
  batchId: string;
  deaths: number;
  culls: number;
  /** A breeder flock's cocks that died (deaths count the hens). */
  cockDeaths: number;
  notes: string;
  /** Layers: the eggs collected (cracked ones too) and cracked. */
  eggs: { collected: number; cracked: number } | null;
  /** Birds weighed: their average, in grams. */
  avgWeightGrams: number | null;
};

export type FarmDayInput = { date: string; batches: FarmDayBatch[] };

/** At most this many batches on a farm's day: more is a mistake, not a farm. */
export const MAX_DAY_BATCHES = 200;

const num = (v: unknown, empty: number | null) => (v === "" || v === undefined || v === null ? empty : v);

/**
 * The answers as sent, shaped: empty counts are 0, a batch named twice is said once (its last), and
 * anything that isn't a batch's answers is left out. The numbers are checked against each batch
 * (`validateLog`) on the server, where the birds left are known.
 */
export function cleanFarmDay(raw: Record<string, unknown>): FarmDayInput {
  const list = Array.isArray(raw.batches) ? (raw.batches as unknown[]).slice(0, MAX_DAY_BATCHES) : [];
  const byBatch = new Map<string, FarmDayBatch>();
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const b = item as Record<string, unknown>;
    if (typeof b.batchId !== "string" || !b.batchId) continue;
    const eggs = b.eggs && typeof b.eggs === "object" ? (b.eggs as Record<string, unknown>) : null;
    byBatch.set(b.batchId, {
      batchId: b.batchId,
      deaths: num(b.deaths, 0) as number,
      culls: num(b.culls, 0) as number,
      cockDeaths: num(b.cockDeaths, 0) as number,
      notes: typeof b.notes === "string" ? b.notes.trim() : "",
      eggs: eggs ? { collected: num(eggs.collected, 0) as number, cracked: num(eggs.cracked, 0) as number } : null,
      avgWeightGrams: num(b.avgWeightGrams, null) as number | null,
    });
  }
  return { date: typeof raw.date === "string" ? raw.date : "", batches: [...byBatch.values()] };
}

/** A batch's answers on the day, or a fine day (nothing died, nothing to say) when it wasn't named. */
export function answersFor(day: Pick<FarmDayInput, "batches">, batchId: string): FarmDayBatch {
  return (
    day.batches.find((b) => b.batchId === batchId) ?? {
      batchId,
      deaths: 0,
      culls: 0,
      cockDeaths: 0,
      notes: "",
      eggs: null,
      avgWeightGrams: null,
    }
  );
}
