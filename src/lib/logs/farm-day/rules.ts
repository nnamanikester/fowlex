/**
 * The farm's day (Phase 20): what a farm says once a day, for every batch with birds. Browser-safe,
 * shared by the log's screens and the server. A batch not named is fine: nothing died, nothing to
 * say. Dates are the farm's calendar days.
 */

/** Where the farm's day is saved: POST to save (or, with `version`, to change it), GET `?date=` to open it. */
export const FARM_DAYS = "/api/logs/day";

/** What someone sees when birds aren't alright, a tap each. */
export const SIGNS = ["not_eating", "coughing", "droopy", "loose_droppings", "other"] as const;
export type Sign = (typeof SIGNS)[number];
export const SIGN_WORDS: Record<Sign, string> = {
  not_eating: "Not eating",
  coughing: "Coughing",
  droopy: "Droopy",
  loose_droppings: "Loose droppings",
  other: "Something else",
};

/** A photo, once uploaded. */
export type Photo = { url: string; name: string };

/** What was said about one batch: only batches with something to say are named. */
export type FarmDayBatch = {
  batchId: string;
  deaths: number;
  culls: number;
  /** A breeder flock's cocks that died (deaths count the hens). */
  cockDeaths: number;
  /** What was seen (`SIGNS`), when the batch wasn't alright. */
  signs: Sign[];
  notes: string;
  photo: Photo | null;
  /** Layers: the eggs collected (cracked ones too) and cracked. */
  eggs: { collected: number; cracked: number } | null;
  /** Birds weighed: their average, in grams. */
  avgWeightGrams: number | null;
};

/** Medicine or a vaccine given that day, from the store: the batches that got it and how much each. */
export type FarmDayMedicine = { itemId: string; batchIds: string[]; quantity: number };

/** Something from the store that finished that day (bags of feed, of shavings…), in the item's unit. */
export type FarmDayFinished = { itemId: string; quantity: number };

export type FarmDayInput = {
  date: string;
  batches: FarmDayBatch[];
  medicine: FarmDayMedicine[];
  finished: FarmDayFinished[];
};

/** At most this many medicines on one day. */
export const MAX_DAY_MEDICINE = 20;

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
      signs: Array.isArray(b.signs) ? SIGNS.filter((s) => (b.signs as unknown[]).includes(s)) : [],
      notes: typeof b.notes === "string" ? b.notes.trim() : "",
      photo: photoOf(b.photo),
      eggs: eggs ? { collected: num(eggs.collected, 0) as number, cracked: num(eggs.cracked, 0) as number } : null,
      avgWeightGrams: num(b.avgWeightGrams, null) as number | null,
    });
  }
  const medicine = (Array.isArray(raw.medicine) ? (raw.medicine as unknown[]) : [])
    .slice(0, MAX_DAY_MEDICINE)
    .flatMap((m) => {
      if (!m || typeof m !== "object") return [];
      const x = m as Record<string, unknown>;
      if (typeof x.itemId !== "string" || !x.itemId) return [];
      const ids = Array.isArray(x.batchIds) ? (x.batchIds as unknown[]).filter((b) => typeof b === "string") : [];
      return [{ itemId: x.itemId, batchIds: [...new Set(ids as string[])], quantity: num(x.quantity, 1) as number }];
    });
  // Each item once: two lines for one item add up.
  const finished = new Map<string, FarmDayFinished>();
  for (const f of (Array.isArray(raw.finished) ? (raw.finished as unknown[]) : []).slice(0, MAX_DAY_MEDICINE)) {
    if (!f || typeof f !== "object") continue;
    const x = f as Record<string, unknown>;
    if (typeof x.itemId !== "string" || !x.itemId) continue;
    const q = num(x.quantity, 0) as number;
    const before = finished.get(x.itemId)?.quantity ?? 0;
    finished.set(x.itemId, { itemId: x.itemId, quantity: typeof q === "number" ? before + q : q });
  }
  return {
    date: typeof raw.date === "string" ? raw.date : "",
    batches: [...byBatch.values()],
    medicine,
    finished: [...finished.values()],
  };
}

/** An uploaded photo (the app's own uploads, or https), else none. */
function photoOf(raw: unknown): Photo | null {
  if (!raw || typeof raw !== "object") return null;
  const { url, name } = raw as Record<string, unknown>;
  if (typeof url !== "string" || !/^(https:\/\/|\/api\/uploads\/)/.test(url) || url.length > 2000) return null;
  return { url, name: typeof name === "string" ? name.slice(0, 200) : "" };
}

/** A batch's answers on the day, or a fine day (nothing died, nothing to say) when it wasn't named. */
export function answersFor(day: Pick<FarmDayInput, "batches">, batchId: string): FarmDayBatch {
  return (
    day.batches.find((b) => b.batchId === batchId) ?? {
      batchId,
      deaths: 0,
      culls: 0,
      cockDeaths: 0,
      signs: [],
      notes: "",
      photo: null,
      eggs: null,
      avgWeightGrams: null,
    }
  );
}
