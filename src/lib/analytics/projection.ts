/**
 * A monthly series carried on (browser-safe): the phase 9 model for how much history there is (a
 * straight line under six months, Holt's trend after), as points for a forecast chart.
 */
import { bestFit } from "@/lib/forecast/holt";
import { addMonths, forecastPoints, type ForecastPoint } from "@/lib/forecast/points";

export type Projection = {
  points: ForecastPoint[];
  method: "line" | "holt" | "holt-winters" | null;
  lowConfidence: boolean;
};

/**
 * `history` is whole months, oldest first. Money that can't go below nothing (income, costs)
 * passes `floor`; profit can.
 */
export function project(history: { month: string; value: number }[], ahead: number, floor = true): Projection {
  const fit = bestFit(history.map((h) => h.value));
  if (!fit || !history.length) return { points: forecastPoints(history, [], null), method: null, lowConfidence: false };
  const last = history.at(-1)!.month;
  const months = Array.from({ length: ahead }, (_, i) => addMonths(last, i + 1));
  const clamp = (v: number) => (floor ? Math.max(0, v) : v);
  const points = fit.forecast(ahead).map((p) => ({ mean: clamp(p.mean), low: clamp(p.low), high: clamp(p.high) }));
  return { points: forecastPoints(history, months, points), method: fit.method, lowConfidence: fit.lowConfidence };
}
