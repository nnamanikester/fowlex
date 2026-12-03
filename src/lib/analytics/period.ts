/**
 * The periods an analytics page can show (browser-safe), and the one before each to compare with.
 * Months are "YYYY-MM", days Lagos "YYYY-MM-DD".
 *
 * A period is a range of days, `from` to `to`, both inclusive; it never runs past today. Charts
 * that go month by month use `months`, the months it touches; a bar for a month the range only
 * partly covers counts just its days in the range (`monthIn`). The period before is the same
 * length just before it: the month before for "This month" (to the same day), the year before for
 * "Last year", the 30 days before for "Last 30 days" or a custom range.
 */
import { formatRange } from "@/lib/dates";
import { addMonths } from "@/lib/forecast/points";

export const PERIODS = ["month", "last-month", "last-30", "3m", "6m", "12m", "year", "last-year", "custom"] as const;
export type Period = (typeof PERIODS)[number];
/** The choices in the list: every period but custom, which has its own dates. */
export const PRESET_PERIODS = PERIODS.filter((p) => p !== "custom");
export const PERIOD_LABELS: Record<Period, string> = {
  month: "This month",
  "last-month": "Last month",
  "last-30": "Last 30 days",
  "3m": "Last 3 months",
  "6m": "Last 6 months",
  "12m": "Last 12 months",
  year: "This year",
  "last-year": "Last year",
  custom: "Custom dates",
};

export type DayRange = { from: string; to: string };

export type PeriodRange = {
  period: Period;
  from: string;
  to: string;
  /** The months it touches, oldest first. */
  months: string[];
  /** The same length just before it, to compare with. */
  previous: { from: string; to: string; months: string[] };
};

const isDay = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const toUTC = (d: string) => Date.parse(`${d}T00:00:00Z`);
const fromUTC = (t: number) => new Date(t).toISOString().slice(0, 10);
export const shiftDay = (d: string, days: number) => fromUTC(toUTC(d) + days * 86_400_000);
const daysIn = (r: DayRange) => Math.round((toUTC(r.to) - toUTC(r.from)) / 86_400_000) + 1;

export const lastDayOf = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};

/** The months a range of days touches, oldest first. */
export function monthsOf({ from, to }: DayRange): string[] {
  const months: string[] = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = addMonths(m, 1)) months.push(m);
  return months;
}

/** A month's days that fall in the period: for a chart bar that counts only what's in range. */
export function monthIn(period: DayRange, month: string): DayRange {
  const first = `${month}-01`;
  const last = lastDayOf(month);
  return { from: first > period.from ? first : period.from, to: last < period.to ? last : period.to };
}

/**
 * The whole months a period touches, to today: for money worked out a month at a time (profit and
 * loss shares the farm's costs out by month), so a part month can't be cut.
 */
export function wholeMonths(period: PeriodRange, today: string): PeriodRange {
  const { months } = period;
  const end = lastDayOf(months.at(-1)!);
  const to = end < today ? end : today;
  // Compared with as many whole months just before; a part month this month, with the same part.
  const prior = months.map((m) => addMonths(m, -months.length));
  const priorEnd = lastDayOf(prior.at(-1)!);
  const sameDay = `${prior.at(-1)}-${to.slice(8)}`;
  return {
    ...period,
    from: `${months[0]}-01`,
    to,
    previous: {
      from: `${prior[0]}-01`,
      to: to === end ? priorEnd : sameDay < priorEnd ? sameDay : priorEnd,
      months: prior,
    },
  };
}

const range = (period: Period, r: DayRange, previous: DayRange): PeriodRange => ({
  period,
  ...r,
  months: monthsOf(r),
  previous: { ...previous, months: monthsOf(previous) },
});

/** The same number of days just before a range. */
const before = (r: DayRange): DayRange => ({ from: shiftDay(r.from, -daysIn(r)), to: shiftDay(r.from, -1) });

/** Whole months ending this month, compared with as many months before, to the same day. */
function lastMonths(period: Period, length: number, today: string): PeriodRange {
  const current = today.slice(0, 7);
  const first = addMonths(current, 1 - length);
  const priorLast = addMonths(current, -length);
  // Up to the same day of the month, so a part month is compared with a part month.
  const day = today.slice(8);
  const end = lastDayOf(priorLast);
  const sameDay = `${priorLast}-${day}` < end ? `${priorLast}-${day}` : end;
  return range(period, { from: `${first}-01`, to: today }, { from: `${addMonths(first, -length)}-01`, to: sameDay });
}

/**
 * A preset's days, as of today. Custom needs its own days: see `customRange`; asked for here, it's
 * this month.
 */
export function periodRange(period: Period, today: string): PeriodRange {
  const current = today.slice(0, 7);
  const year = Number(today.slice(0, 4));
  switch (period) {
    case "last-month": {
      const m = addMonths(current, -1);
      const prior = addMonths(m, -1);
      return range(period, { from: `${m}-01`, to: lastDayOf(m) }, { from: `${prior}-01`, to: lastDayOf(prior) });
    }
    case "last-30": {
      const r = { from: shiftDay(today, -29), to: today };
      return range(period, r, before(r));
    }
    case "3m":
      return lastMonths(period, 3, today);
    case "6m":
      return lastMonths(period, 6, today);
    case "12m":
      return lastMonths(period, 12, today);
    case "year":
      return lastMonths(period, Number(current.slice(5)), today);
    case "last-year":
      return range(
        period,
        { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` },
        { from: `${year - 2}-01-01`, to: `${year - 2}-12-31` },
      );
    default:
      return lastMonths("month", 1, today);
  }
}

/** The earliest day a custom range may start: ten years back is far enough for any farm's records. */
const EARLIEST_YEARS = 10;

/** Days chosen by hand: kept in order, never past today, compared with as many days before. */
export function customRange(from: string, to: string, today: string): PeriodRange {
  const earliest = `${Number(today.slice(0, 4)) - EARLIEST_YEARS}-01-01`;
  const clamp = (d: string) => (d > today ? today : d < earliest ? earliest : d);
  let [a, b] = [clamp(from), clamp(to)];
  if (a > b) [a, b] = [b, a];
  const r = { from: a, to: b };
  return range("custom", r, before(r));
}

type Query = URLSearchParams | Record<string, string | string[] | undefined>;
const get = (q: Query, key: string) => {
  const v = q instanceof URLSearchParams ? q.get(key) : q[key];
  return Array.isArray(v) ? v[0] : (v ?? undefined);
};

/** A period from the address, or the default when it's missing or unknown. */
export const readPeriod = (raw: unknown, fallback: Period = "6m"): Period =>
  PERIODS.includes(raw as Period) ? (raw as Period) : fallback;

/**
 * The period an address asks for: `?period=last-30`, or `?period=custom&from=…&to=…`. Custom dates
 * that aren't days fall back to the default.
 */
export function readRange(query: Query, today: string, fallback: Exclude<Period, "custom"> = "6m"): PeriodRange {
  const period = readPeriod(get(query, "period"), fallback);
  if (period !== "custom") return periodRange(period, today);
  const from = get(query, "from");
  const to = get(query, "to");
  return isDay(from) && isDay(to) ? customRange(from, to, today) : periodRange(fallback, today);
}

/** A period in a sentence: "this month", "last 30 days", or the days chosen ("3–9 Nov 2026"). */
export const periodWords = (p: Pick<PeriodRange, "period" | "from" | "to">) =>
  p.period === "custom" ? formatRange(p) : PERIOD_LABELS[p.period].toLowerCase();
