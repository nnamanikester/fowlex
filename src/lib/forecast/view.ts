/** What the forecasts page can show (browser-safe): the measure, and how many months ahead. */
export const MEASURES = ["revenue", "costs", "profit"] as const;
export type Measure = (typeof MEASURES)[number];
export const MEASURE_LABELS: Record<Measure, string> = { revenue: "Income", costs: "Costs", profit: "Profit" };
export const AHEAD = [3, 6, 12] as const;
