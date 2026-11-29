/**
 * A laying flock's numbers and its egg forecast (browser-safe: pure, from the batch and its logs).
 *
 *   hen-day % = eggs laid that day ÷ hens alive that day × 100
 *   feed per dozen = kg of feed eaten while laying ÷ (eggs laid ÷ 12)
 *   eggs per hen housed = all eggs laid ÷ hens placed
 *
 * The forecast runs the flock to the end of its laying period: hens alive, losing them at the
 * flock's own death rate; each week's eggs from the brown-layer laying curve, moved by how this
 * flock lays against it; good eggs as trays, priced at the farm's own egg price.
 */
import { ageOn, daysBetween, endOfLayOn, placedCount, pointOfLayOn } from "@/lib/batches/rules";
import { addDays } from "@/lib/dates";
import { TRAY } from "@/lib/logs/rules";

type Flock = {
  placedOn: string;
  ageAtPlacementDays: number;
  pointOfLayAgeDays: number;
  layWeeks: number;
  delivered: number;
  deadOnArrival: number;
};
type Log = {
  date: string;
  endDate?: string | null;
  deaths: number;
  culls: number;
  sold: number;
  feedKg: number;
  eggs?: { collected: number; cracked: number } | null;
};

const round = (x: number, places: number) => Math.round(x * 10 ** places) / 10 ** places;

/** Hen-day production, in percent to one place; null with no hens. */
export const henDay = (eggs: number, hens: number) => (hens > 0 ? round((eggs / hens) * 100, 1) : null);
/** Kg of feed for each dozen eggs, to two places; null with no eggs. */
export const feedPerDozen = (feedKg: number, eggs: number) => (eggs > 0 ? round(feedKg / (eggs / 12), 2) : null);

/**
 * A brown layer's hen-day % by week of age (Isa Brown, Lohmann Brown and their like): laying from
 * 18 weeks, a peak of about 95% from 25 to 32 weeks, then easing down about half a point a week.
 */
const CURVE: [number, number][] = [
  [18, 0],
  [19, 10],
  [20, 35],
  [21, 65],
  [22, 82],
  [23, 90],
  [25, 94],
  [28, 95],
  [32, 94],
  [40, 91],
  [50, 87],
  [60, 82],
  [70, 77],
  [80, 72],
  [90, 67],
];
/** The standard hen-day % at an age in days, on the flock's own point of lay (the curve's 18 weeks). */
export function standardHenDay(ageDays: number, pointOfLayAgeDays = 126) {
  const weeks = (ageDays - pointOfLayAgeDays) / 7 + 18;
  if (weeks <= CURVE[0][0]) return 0;
  const last = CURVE[CURVE.length - 1];
  if (weeks >= last[0]) return last[1];
  const i = CURVE.findIndex(([w]) => w > weeks);
  const [w0, p0] = CURVE[i - 1];
  const [w1, p1] = CURVE[i];
  return round(p0 + ((p1 - p0) * (weeks - w0)) / (w1 - w0), 1);
}

/** One row per day the logs cover: a week's or month's log shared out evenly over its days. */
function days(logs: Log[]) {
  return logs
    .flatMap((l) => {
      const n = l.endDate ? daysBetween(l.date, l.endDate) + 1 : 1;
      return Array.from({ length: n }, (_, i) => ({
        date: addDays(l.date, i),
        removed: (l.deaths + l.culls + l.sold) / n,
        deaths: l.deaths / n,
        feedKg: l.feedKg / n,
        eggs: l.eggs ? l.eggs.collected / n : null,
        cracked: l.eggs ? l.eggs.cracked / n : 0,
      }));
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

export type LayerKpis = {
  /** The last 7 days with eggs logged: hen-day % and the standard for the flock's age. */
  henDay: number | null;
  standard: number | null;
  /** Since the first eggs. */
  henDayToDate: number | null;
  feedPerDozen: number | null;
  eggsPerHenHoused: number;
  eggs: number;
  /** Cracked as a share of eggs collected, in percent. */
  crackedPct: number | null;
  /** Hen-day % each day eggs were logged, beside the standard, for the chart. */
  rows: { label: string; date: string; actual: number | null; standard: number }[];
};

export function layerKpis(flock: Flock, logs: Log[], today: string): LayerKpis {
  const placed = placedCount(flock);
  let alive = placed;
  const laying: { date: string; hens: number; eggs: number; cracked: number; feedKg: number }[] = [];
  for (const d of days(logs)) {
    // Hens alive that day: those left from the day before (the day's losses come off after).
    if (d.eggs !== null) laying.push({ date: d.date, hens: alive, eggs: d.eggs, cracked: d.cracked, feedKg: d.feedKg });
    alive -= d.removed;
  }
  const sum = (rows: typeof laying, k: "hens" | "eggs" | "cracked" | "feedKg") => rows.reduce((n, r) => n + r[k], 0);
  const week = laying.slice(-7);
  const eggs = sum(laying, "eggs");
  const age = ageOn(flock, week.at(-1)?.date ?? today);
  return {
    henDay: week.length ? henDay(sum(week, "eggs"), sum(week, "hens")) : null,
    standard: week.length ? standardHenDay(age, flock.pointOfLayAgeDays) : null,
    henDayToDate: laying.length ? henDay(eggs, sum(laying, "hens")) : null,
    feedPerDozen: feedPerDozen(sum(laying, "feedKg"), eggs),
    eggsPerHenHoused: placed ? round(eggs / placed, 1) : 0,
    eggs: Math.round(eggs),
    crackedPct: eggs ? round((sum(laying, "cracked") / eggs) * 100, 1) : null,
    rows: laying.map((r) => {
      const a = ageOn(flock, r.date);
      return {
        label: `Week ${Math.floor(a / 7) + 1}`,
        date: r.date,
        actual: henDay(r.eggs, r.hens),
        standard: standardHenDay(a, flock.pointOfLayAgeDays),
      };
    }),
  };
}

export type EggForecast = {
  /** Each week from now to the end of lay. */
  weeks: { from: string; hens: number; henDay: number; trays: number; incomeKobo: number | null }[];
  trays: number;
  incomeKobo: number | null;
  /** How this flock lays against the curve (1 = on it), used for every week ahead. */
  ratio: number;
  /** Hens lost a day, as a share of those alive. */
  dailyLoss: number;
};

/**
 * Eggs to come, week by week, to the end of the laying period. `alive` is hens on the farm today;
 * `trayKobo` is what a tray sells for (null when the farm hasn't sold eggs, so no income is shown).
 */
export function eggForecast(
  flock: Flock,
  logs: Log[],
  alive: number,
  today: string,
  trayKobo: number | null,
): EggForecast {
  const k = layerKpis(flock, logs, today);
  // Laying ahead of or behind the curve, held within reason: a bad week isn't the rest of the year.
  const ratio = k.henDay !== null && k.standard ? Math.min(1.2, Math.max(0.5, k.henDay / k.standard)) : 1;
  // The flock's own death rate a day since it was placed; a new flock assumes a typical 0.03%.
  const lived = Math.max(1, daysBetween(flock.placedOn, today));
  const lost = logs.reduce((n, l) => n + l.deaths + l.culls, 0);
  const dailyLoss = lost ? lost / placedCount(flock) / lived : 0.0003;
  const good = k.crackedPct === null ? 0.98 : 1 - k.crackedPct / 100;

  const end = endOfLayOn(flock);
  const weeks: EggForecast["weeks"] = [];
  let hens = alive;
  for (let from = today < pointOfLayOn(flock) ? pointOfLayOn(flock) : today; from < end; from = addDays(from, 7)) {
    hens = hens * (1 - dailyLoss) ** 7;
    const rate = Math.min(100, standardHenDay(ageOn(flock, from) + 3, flock.pointOfLayAgeDays) * ratio);
    const trays = Math.floor((hens * (rate / 100) * Math.min(7, daysBetween(from, end)) * good) / TRAY);
    weeks.push({
      from,
      hens: Math.round(hens),
      henDay: round(rate, 1),
      trays,
      incomeKobo: trayKobo === null ? null : trays * trayKobo,
    });
  }
  const trays = weeks.reduce((n, w) => n + w.trays, 0);
  return {
    weeks,
    trays,
    incomeKobo: trayKobo === null ? null : trays * trayKobo,
    ratio: round(ratio, 2),
    dailyLoss,
  };
}
