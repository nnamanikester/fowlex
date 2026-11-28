/**
 * Profit added up month by month (browser-safe), and when the farm is paid back: the month the
 * running total climbs from below nothing to nothing or more.
 *
 * - `since`: it has never been below nothing (in profit from its first month).
 * - a month: the last time it climbed back, in history or in the forecast.
 * - null: still below nothing at the end of what's shown.
 */
export function runningTotal(rows: { month: string; kobo: number; forecast: boolean }[]) {
  let total = 0;
  let wasBelow = false;
  let paidBack: string | null = null;
  const points = rows.map((r) => {
    total += r.kobo;
    if (total < 0) {
      wasBelow = true;
      paidBack = null;
    } else if (wasBelow && !paidBack) paidBack = r.month;
    return { month: r.month, kobo: total, forecast: r.forecast };
  });
  const breakEven: { month: string; forecast: boolean } | "since" | null = !rows.length
    ? null
    : !wasBelow
      ? "since"
      : paidBack
        ? { month: paidBack, forecast: rows.find((r) => r.month === paidBack)!.forecast }
        : null;
  return { points, breakEven };
}
