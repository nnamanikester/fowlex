/**
 * The periods an analytics page can show (browser-safe), and the one before each to compare with.
 * Months are "YYYY-MM", days Lagos "YYYY-MM-DD"; a period ends today.
 */
import { addMonths } from "@/lib/forecast/points";

export const PERIODS = ["month", "3m", "6m", "12m", "year"] as const;
export type Period = (typeof PERIODS)[number];
export const PERIOD_LABELS: Record<Period, string> = {
  month: "This month",
  "3m": "3 months",
  "6m": "6 months",
  "12m": "12 months",
  year: "This year",
};

export type PeriodRange = {
  period: Period;
  from: string;
  to: string;
  /** Its months, oldest first, this one last. */
  months: string[];
  /** The same length just before it, to compare with (to the same day of its last month). */
  previous: { from: string; to: string; months: string[] };
};

/** A period from the address, or the default when it's missing or unknown. */
export const readPeriod = (raw: unknown, fallback: Period = "6m"): Period =>
  PERIODS.includes(raw as Period) ? (raw as Period) : fallback;

const lastDay = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};

export function periodRange(period: Period, today: string): PeriodRange {
  const current = today.slice(0, 7);
  const length =
    period === "month"
      ? 1
      : period === "3m"
        ? 3
        : period === "6m"
          ? 6
          : period === "12m"
            ? 12
            : Number(current.slice(5));
  const months = Array.from({ length }, (_, i) => addMonths(current, i - length + 1));
  const before = months.map((m) => addMonths(m, -length));
  // Up to the same day of the month, so a part month is compared with a part month.
  const day = today.slice(8);
  const sameDay = (month: string) => {
    const end = lastDay(month);
    return `${month}-${day}` < end ? `${month}-${day}` : end;
  };
  return {
    period,
    from: `${months[0]}-01`,
    to: today,
    months,
    previous: { from: `${before[0]}-01`, to: sameDay(before.at(-1)!), months: before },
  };
}
