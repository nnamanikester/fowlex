/** What the forecasts page can show (browser-safe): the measure, and how many months ahead. */
export const MEASURES = ["revenue", "costs", "profit"] as const;
export type Measure = (typeof MEASURES)[number];
export const MEASURE_LABELS: Record<Measure, string> = { revenue: "Income", costs: "Costs", profit: "Profit" };
export const AHEAD = [3, 6, 12] as const;
/** The furthest a forecast looks: two years. */
export const MAX_AHEAD = 24;
/** How many months ahead the address asks for: 1 to 24, or 6. */
export const readAhead = (raw: unknown) => {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= MAX_AHEAD ? n : 6;
};
