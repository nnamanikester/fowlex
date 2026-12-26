// Safe for the browser: how a count's use is shared across batches (Phase 14.3), worked out pure.
import { ageOn } from "@/lib/batches/rules";
import { addDays } from "@/lib/dates";
import type { Category } from "./rules";

/**
 * How an item's use is shared:
 * - `intake`: feed, by what each batch's birds eat for their age and number;
 * - `brooding`: charcoal (and firewood), to the batches still brooding, which it warms, else by
 *   bird-days;
 * - `bird-days`: litter, disinfectant, packaging, diesel and the rest, by birds alive × days.
 */
export type ShareRule = "intake" | "brooding" | "bird-days";
export function ruleOf(item: { category: Category; name: string }): ShareRule {
  if (item.category === "feed") return "intake";
  if (item.category === "fuel" && /charcoal|firewood|\bwood\b/i.test(item.name)) return "brooding";
  return "bird-days";
}

/** Chicks are brooding (kept warm) for their first three weeks. */
export const BROODING_DAYS = 21;

/**
 * A broiler's feed eaten to each day of age, grams a bird (Ross 308 performance objectives, the
 * breed the growth curve uses), so a day's intake is the difference between two days.
 */
export const BROILER_FEED: [day: number, grams: number][] = [
  [0, 0],
  [7, 170],
  [14, 620],
  [21, 1330],
  [28, 2360],
  [35, 3670],
  [42, 5210],
  [49, 6880],
  [56, 8600],
];
/** A pullet's and a laying hen's feed a day, grams a bird, by age (brown layers). */
export const LAYER_INTAKE: [day: number, grams: number][] = [
  [0, 10],
  [42, 45],
  [126, 90],
  [154, 115],
  [700, 115],
];

/** Between two published points, or the last beyond them. */
function along(curve: [number, number][], day: number) {
  if (day <= curve[0][0]) return curve[0][1];
  const i = curve.findIndex(([d]) => d >= day);
  if (i === -1) {
    // Past the table: a broiler's cumulative goes on at its last week's rate.
    const [d0, g0] = curve.at(-2)!;
    const [d1, g1] = curve.at(-1)!;
    return g1 + ((g1 - g0) * (day - d1)) / (d1 - d0);
  }
  const [d1, g1] = curve[i];
  if (d1 === day) return g1;
  const [d0, g0] = curve[i - 1];
  return g0 + ((g1 - g0) * (day - d0)) / (d1 - d0);
}

/** What one bird of this type and age eats in a day, in grams. */
export function intakeGrams(type: "broiler" | "layer", age: number) {
  if (type === "layer") return along(LAYER_INTAKE, Math.max(0, age));
  const day = Math.max(1, age);
  return along(BROILER_FEED, day) - along(BROILER_FEED, day - 1);
}

export type ShareBatch = {
  id: string;
  type: "broiler" | "layer";
  placedOn: string;
  ageAtPlacementDays: number;
  /** Birds alive on a day (0 before placing). */
  alive: (day: string) => number;
};

/** The days a count's use covers: from the day after the last count to the day of this one, at least that day. */
export function daysCovered(lastCount: string | null, countDay: string) {
  const first = lastCount && lastCount < countDay ? addDays(lastCount, 1) : countDay;
  const days: string[] = [];
  for (let d = first; d <= countDay; d = addDays(d, 1)) days.push(d);
  return days;
}

/**
 * Each batch's weight in the share: its birds' intake, its brooding bird-days, or its bird-days,
 * over the days covered. Charcoal with no batch brooding then falls back to bird-days.
 */
export function shareWeights(rule: ShareRule, batches: ShareBatch[], days: string[]) {
  const weigh = (keep: (b: ShareBatch, day: string) => number) =>
    new Map(batches.map((b) => [b.id, days.reduce((n, day) => n + keep(b, day), 0)] as const));
  const birds = (b: ShareBatch, day: string) => (day < b.placedOn ? 0 : Math.max(0, b.alive(day)));
  if (rule === "intake") return weigh((b, day) => birds(b, day) * intakeGrams(b.type, ageOn(b, day)));
  if (rule === "brooding") {
    const brooding = weigh((b, day) => (ageOn(b, day) < BROODING_DAYS ? birds(b, day) : 0));
    if ([...brooding.values()].some((w) => w > 0)) return brooding;
  }
  return weigh(birds);
}

/**
 * `total` shared by `weights`, to the thousandth (how stock is kept), adding up exactly: each
 * gets its share rounded down, and the thousandths left go to the largest remainders. Batches
 * with no weight get nothing; with no weight at all, nothing is shared.
 */
export function splitExactly(total: number, weights: Map<string, number>) {
  const sum = [...weights.values()].reduce((n, w) => n + w, 0);
  const out = new Map<string, number>();
  if (!(sum > 0) || !(total > 0)) return out;
  const units = Math.round(total * 1000);
  const parts = [...weights].filter(([, w]) => w > 0).map(([id, w]) => ({ id, exact: (units * w) / sum }));
  for (const p of parts) out.set(p.id, Math.floor(p.exact));
  let left = units - parts.reduce((n, p) => n + Math.floor(p.exact), 0);
  for (const p of [...parts].sort((a, b) => b.exact - Math.floor(b.exact) - (a.exact - Math.floor(a.exact)))) {
    if (left <= 0) break;
    out.set(p.id, out.get(p.id)! + 1);
    left--;
  }
  return new Map([...out].filter(([, u]) => u > 0).map(([id, u]) => [id, u / 1000]));
}
