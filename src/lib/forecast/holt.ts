/**
 * Forecasting a monthly series (browser-safe): Holt's linear trend, Holt-Winters with a yearly
 * season, and a straight line for short histories, each with an 80% likely range.
 *
 * Holt (level ℓ, trend b, smoothing α and β):
 *   ŷ(t) = ℓ(t−1) + b(t−1)
 *   ℓ(t) = α·y(t) + (1−α)·(ℓ(t−1) + b(t−1))
 *   b(t) = β·(ℓ(t) − ℓ(t−1)) + (1−β)·b(t−1)
 * Holt-Winters adds a season s of m months, taken off before smoothing the level:
 *   ℓ(t) = α·(y(t) − s(t−m)) + (1−α)·(ℓ(t−1) + b(t−1))
 *   s(t) = γ·(y(t) − ℓ(t−1) − b(t−1)) + (1−γ)·s(t−m)
 * The smoothing is picked by trying a grid of values and keeping the one whose one-month-ahead
 * forecasts were closest to what happened. The range around h months ahead widens with h, by
 * Hyndman & Athanasopoulos's formulas for these models (Forecasting: Principles and Practice,
 * table 8.8), from the spread σ of those one-month-ahead errors.
 */
import { linearRegression, linearRegressionLine } from "simple-statistics";

/** How many standard deviations either side hold 80% of a normal spread. */
export const Z80 = 1.2816;

export type Point = { mean: number; low: number; high: number };
export type Method = "line" | "holt" | "holt-winters";
export type Fit = {
  method: Method;
  alpha: number;
  beta: number;
  gamma: number | null;
  /** One-month-ahead forecasts over the history, the first `fitted.length` months. */
  fitted: number[];
  /** The spread of the one-month-ahead errors. */
  sigma: number;
  forecast: (ahead: number) => Point[];
};

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => sum(xs) / xs.length;

/** The level, trend and (Holt-Winters) season after running through the series. */
type Run = { fitted: number[]; sse: number; level: number; trend: number; season: number[] };

function runHolt(y: number[], alpha: number, beta: number, level0: number, trend0: number): Run {
  let level = level0;
  let trend = trend0;
  const fitted: number[] = [];
  let sse = 0;
  for (const v of y) {
    const f = level + trend;
    fitted.push(f);
    sse += (v - f) ** 2;
    const before = level;
    level = alpha * v + (1 - alpha) * (level + trend);
    trend = beta * (level - before) + (1 - beta) * trend;
  }
  return { fitted, sse, level, trend, season: [] };
}

function runWinters(
  y: number[],
  m: number,
  alpha: number,
  beta: number,
  gamma: number,
  level0: number,
  trend0: number,
  season0: number[],
): Run {
  let level = level0;
  let trend = trend0;
  const season = [...season0];
  const fitted: number[] = [];
  let sse = 0;
  y.forEach((v, t) => {
    const s = season[t];
    const f = level + trend + s;
    fitted.push(f);
    sse += (v - f) ** 2;
    const [levelBefore, trendBefore] = [level, trend];
    level = alpha * (v - s) + (1 - alpha) * (levelBefore + trendBefore);
    trend = beta * (level - levelBefore) + (1 - beta) * trendBefore;
    season.push(gamma * (v - levelBefore - trendBefore) + (1 - gamma) * s);
  });
  return { fitted, sse, level, trend, season: season.slice(-m) };
}

/** 0.05 to 0.95: the smoothing values tried. */
const GRID = Array.from({ length: 19 }, (_, i) => Math.round((i + 1) * 5) / 100);

/** How far the forecast h months ahead may miss, for Holt (γ = 0) and Holt-Winters. */
function spread(sigma: number, alpha: number, beta: number, gamma: number, m: number, h: number) {
  // In the book's form the trend's smoothing is α·β.
  const b = alpha * beta;
  const k = m ? Math.floor((h - 1) / m) : 0;
  const variance =
    sigma ** 2 *
    (1 +
      (h - 1) * (alpha ** 2 + alpha * b * h + (b ** 2 * h * (2 * h - 1)) / 6) +
      gamma * k * (2 * alpha + gamma + b * m * (k + 1)));
  return Z80 * Math.sqrt(variance);
}

const band = (mean: number, width: number): Point => ({ mean, low: mean - width, high: mean + width });

/**
 * Holt's linear trend. It starts with the step from the first month to the second as its trend,
 * and a level one step before the first month, so its first forecast is the first month itself:
 * it needs two months. `smoothing` fixes α and β instead of picking them.
 */
export function holt(y: number[], smoothing?: { alpha: number; beta: number }): Fit {
  const trend0 = y[1] - y[0];
  const level0 = y[0] - trend0;
  let best = { alpha: 0, beta: 0, run: null as Run | null };
  for (const alpha of smoothing ? [smoothing.alpha] : GRID)
    for (const beta of smoothing ? [smoothing.beta] : GRID) {
      const run = runHolt(y, alpha, beta, level0, trend0);
      if (!best.run || run.sse < best.run.sse) best = { alpha, beta, run };
    }
  const { alpha, beta } = best;
  const run = best.run!;
  const sigma = Math.sqrt(run.sse / Math.max(1, y.length - 2));
  return {
    method: "holt",
    alpha,
    beta,
    gamma: null,
    fitted: run.fitted,
    sigma,
    forecast: (ahead) =>
      Array.from({ length: ahead }, (_, i) =>
        band(run.level + (i + 1) * run.trend, spread(sigma, alpha, beta, 0, 0, i + 1)),
      ),
  };
}

/**
 * Holt-Winters with a season of `m` months, added on. It starts from the first season's average,
 * the change to the second's, and each month's difference from the first average, so it needs two
 * whole seasons.
 */
export function holtWinters(y: number[], m: number, smoothing?: { alpha: number; beta: number; gamma: number }): Fit {
  const first = y.slice(0, m);
  const level0 = mean(first);
  const trend0 = (mean(y.slice(m, 2 * m)) - level0) / m;
  const season0 = first.map((v) => v - level0);
  let best = { alpha: 0, beta: 0, gamma: 0, run: null as Run | null };
  for (const alpha of smoothing ? [smoothing.alpha] : GRID)
    for (const beta of smoothing ? [smoothing.beta] : GRID)
      for (const gamma of smoothing ? [smoothing.gamma] : GRID) {
        const run = runWinters(y, m, alpha, beta, gamma, level0, trend0, season0);
        if (!best.run || run.sse < best.run.sse) best = { alpha, beta, gamma, run };
      }
  const { alpha, beta, gamma } = best;
  const run = best.run!;
  const sigma = Math.sqrt(run.sse / Math.max(1, y.length - 3));
  return {
    method: "holt-winters",
    alpha,
    beta,
    gamma,
    fitted: run.fitted,
    sigma,
    forecast: (ahead) =>
      Array.from({ length: ahead }, (_, i) =>
        band(run.level + (i + 1) * run.trend + run.season[i % m], spread(sigma, alpha, beta, gamma, m, i + 1)),
      ),
  };
}

/**
 * A straight line through the months, for a short history. The range is the usual one for a new
 * point on a fitted line; with under three months there's no spread to measure, so it's a rough
 * ±30% of the last month.
 */
export function lineFit(y: number[]): Fit {
  const n = y.length;
  const xs = y.map((_, i) => i);
  const line = n > 1 ? linearRegressionLine(linearRegression(xs.map((x) => [x, y[x]]))) : () => y[0];
  const fitted = xs.map(line);
  const sse = sum(y.map((v, i) => (v - fitted[i]) ** 2));
  const sigma = n > 2 ? Math.sqrt(sse / (n - 2)) : 0;
  const xBar = mean(xs);
  const sxx = sum(xs.map((x) => (x - xBar) ** 2));
  return {
    method: "line",
    alpha: 0,
    beta: 0,
    gamma: null,
    fitted,
    sigma,
    forecast: (ahead) =>
      Array.from({ length: ahead }, (_, i) => {
        const x = n + i;
        const width = n > 2 ? Z80 * sigma * Math.sqrt(1 + 1 / n + (x - xBar) ** 2 / sxx) : Math.abs(y[n - 1]) * 0.3;
        return band(line(x), width);
      }),
  };
}

/** Months of history before the trend replaces the straight line, and before the season comes in. */
export const TREND_FROM = 6;
export const SEASON_FROM = 24;

/**
 * The right model for how much history there is: a straight line under six months (and say it's a
 * rough guide), Holt's trend from six, and Holt-Winters once there are two whole years to see a
 * season in. Null with no history.
 */
export function bestFit(y: number[]): (Fit & { lowConfidence: boolean }) | null {
  if (!y.length) return null;
  if (y.length < TREND_FROM) return { ...lineFit(y), lowConfidence: true };
  if (y.length < SEASON_FROM) return { ...holt(y), lowConfidence: false };
  return { ...holtWinters(y, 12), lowConfidence: false };
}
