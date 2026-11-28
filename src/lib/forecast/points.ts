/** A month on a forecast chart: what happened, or what's expected and its likely range. Kobo. */
export type ForecastPoint = {
  month: string;
  actualKobo: number | null;
  forecastKobo: number | null;
  lowKobo: number | null;
  highKobo: number | null;
};

/** `2026-11` moved `n` months on (or back). */
export function addMonths(month: string, n: number) {
  const [y, m] = month.split("-").map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

/**
 * History then forecast, for a chart: each month of history as it happened, then `months` with
 * the forecast and its range, in whole kobo. The last month of history carries the forecast too,
 * so the forecast line joins on where history ends. Without a forecast, history alone.
 */
export function forecastPoints(
  history: { month: string; value: number }[],
  months: string[],
  ahead: { mean: number; low: number; high: number }[] | null,
): ForecastPoint[] {
  const points: ForecastPoint[] = history.map((h) => ({
    month: h.month,
    actualKobo: h.value,
    forecastKobo: null,
    lowKobo: null,
    highKobo: null,
  }));
  if (!ahead || !points.length) return points;
  const last = points.at(-1)!;
  Object.assign(last, { forecastKobo: last.actualKobo, lowKobo: last.actualKobo, highKobo: last.actualKobo });
  months.forEach((month, i) =>
    points.push({
      month,
      actualKobo: null,
      forecastKobo: Math.round(ahead[i].mean),
      lowKobo: Math.round(ahead[i].low),
      highKobo: Math.round(ahead[i].high),
    }),
  );
  return points;
}
