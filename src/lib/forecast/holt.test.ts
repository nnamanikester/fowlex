import { describe, expect, it } from "vitest";

import { bestFit, holt, holtWinters, lineFit, Z80 } from "./holt";

/**
 * Box & Jenkins's airline passengers (thousands a month, 1949–1951), the textbook seasonal series.
 * The expected values come from statsmodels 0.15 (Holt and ExponentialSmoothing) with the same
 * starting values and smoothing, fixed. Holt starts a step before the first month (level y₀ − (y₁ −
 * y₀), trend y₁ − y₀), so its first forecast is the first month.
 */
const AIRLINE = [
  112, 118, 132, 129, 121, 135, 148, 148, 136, 119, 104, 118, 115, 126, 141, 135, 125, 149, 170, 170, 158, 133, 114,
  140, 145, 150, 178, 163, 172, 178, 199, 199, 184, 162, 146, 166,
];

const close = (actual: number[], expected: number[]) => expected.forEach((e, i) => expect(actual[i]).toBeCloseTo(e, 2));

describe("holt", () => {
  it("matches statsmodels on a known series with fixed smoothing", () => {
    const fit = holt(AIRLINE.slice(0, 12), { alpha: 0.5, beta: 0.3 });
    close(
      fit.fitted,
      [112, 118, 124, 135.2, 138.37, 133.3495, 138.0868, 148.4425, 153.5539, 147.4766, 131.6664, 112.1113],
    );
    close(
      fit.forecast(3).map((p) => p.mean),
      [110.2171, 105.3786, 100.54],
    );
  });

  it("widens the range further out, by the book's formula", () => {
    const fit = holt(AIRLINE.slice(0, 12), { alpha: 0.5, beta: 0.3 });
    const [one, two] = fit.forecast(2);
    // One month ahead: σ either side. Two: σ²(1 + α² + α·b·2 + b²·2·3/6) with b = α·β = 0.15.
    expect(one.high - one.mean).toBeCloseTo(Z80 * fit.sigma, 6);
    expect(two.high - two.mean).toBeCloseTo(Z80 * fit.sigma * Math.sqrt(1 + 0.25 + 0.5 * 0.15 * 2 + 0.15 ** 2), 6);
    expect(two.mean - two.low).toBeCloseTo(two.high - two.mean, 6);
  });

  it("picks the smoothing that forecast the history best", () => {
    const fit = holt(AIRLINE.slice(0, 12));
    const sse = (f: { fitted: number[] }) => f.fitted.reduce((n, v, i) => n + (AIRLINE[i] - v) ** 2, 0);
    // No pair of smoothing values on the grid does better.
    for (const alpha of [0.1, 0.5, 0.9])
      for (const beta of [0.1, 0.5, 0.9])
        expect(sse(fit)).toBeLessThanOrEqual(sse(holt(AIRLINE.slice(0, 12), { alpha, beta })) + 1e-9);
    // A steady climb is followed exactly.
    const steady = holt([10, 20, 30, 40, 50, 60]);
    close(
      steady.forecast(2).map((p) => p.mean),
      [70, 80],
    );
    expect(steady.sigma).toBe(0);
  });
});

describe("holtWinters", () => {
  // Starting from the first year's average, the change to the second's, and each month's gap.
  const level0 = AIRLINE.slice(0, 12).reduce((a, b) => a + b) / 12;

  it("matches statsmodels on three years with fixed smoothing", () => {
    const fit = holtWinters(AIRLINE, 12, { alpha: 0.4, beta: 0.1, gamma: 0.3 });
    expect(level0).toBeCloseTo(126.6667, 3);
    close(fit.fitted.slice(-3), [168.994, 152.7014, 170.4049]);
    close(
      fit.forecast(14).map((p) => p.mean),
      [
        167.1244,
        173.1619,
        191.4872,
        182.7735,
        180.747,
        193.7814,
        211.6264,
        211.1473,
        198.3518,
        179.147,
        165.2955,
        // A year ahead takes the season the last month left: ℓ + 12b + s(T), by the book's
        // ŷ(T+h) = ℓ + h·b + s(T + h − m). statsmodels takes s(T − 12) here (187.5138), a year older;
        // its other months agree.
        176.2088 + 12 * 1.57257 - 8.88736,
        185.9953,
        192.0327,
      ],
    );
    expect(fit.fitted.reduce((n, v, i) => n + (AIRLINE[i] - v) ** 2, 0)).toBeCloseTo(1286.9567, 2);
  });

  it("adds the season's own uncertainty after a year", () => {
    const fit = holtWinters(AIRLINE, 12, { alpha: 0.4, beta: 0.1, gamma: 0.3 });
    const width = fit.forecast(13).map((p) => p.high - p.mean);
    const b = 0.04; // α·β
    const plain = (h: number) => 1 + (h - 1) * (0.16 + 0.4 * b * h + (b ** 2 * h * (2 * h - 1)) / 6);
    expect(width[11]).toBeCloseTo(Z80 * fit.sigma * Math.sqrt(plain(12)), 6);
    // At 13 months, k = 1: γ·k·(2α + γ + b·m·(k + 1)) more.
    expect(width[12]).toBeCloseTo(Z80 * fit.sigma * Math.sqrt(plain(13) + 0.3 * (0.8 + 0.3 + b * 12 * 2)), 6);
  });

  it("picks its own smoothing when none is given", () => {
    const fit = holtWinters(AIRLINE, 12);
    const fixed = holtWinters(AIRLINE, 12, { alpha: 0.4, beta: 0.1, gamma: 0.3 });
    expect(fit.sigma).toBeLessThanOrEqual(fixed.sigma);
    expect(fit.gamma).not.toBeNull();
  });
});

describe("lineFit", () => {
  it("draws a straight line with the usual range for a new point", () => {
    const fit = lineFit([100, 120, 130, 160]);
    // Least squares: 99 + 19x.
    close(fit.fitted, [99, 118, 137, 156]);
    const [next] = fit.forecast(1);
    expect(next.mean).toBeCloseTo(175, 6);
    // σ² = 70 ÷ 2; at x = 4, 1 + 1/4 + (4 − 1.5)² ÷ 5.
    expect(next.high - next.mean).toBeCloseTo(Z80 * Math.sqrt(35) * Math.sqrt(1 + 0.25 + 6.25 / 5), 6);
  });

  it("holds a single month level, with a rough ±30%", () => {
    expect(lineFit([200]).forecast(2)).toEqual([
      { mean: 200, low: 140, high: 260 },
      { mean: 200, low: 140, high: 260 },
    ]);
    const two = lineFit([100, 150]).forecast(1)[0];
    expect(two).toEqual({ mean: 200, low: 155, high: 245 });
  });
});

describe("bestFit", () => {
  it("uses a line under six months, Holt from six, Holt-Winters from two years", () => {
    expect(bestFit([])).toBeNull();
    expect(bestFit(AIRLINE.slice(0, 5))).toMatchObject({ method: "line", lowConfidence: true });
    expect(bestFit(AIRLINE.slice(0, 6))).toMatchObject({ method: "holt", lowConfidence: false });
    expect(bestFit(AIRLINE.slice(0, 23))).toMatchObject({ method: "holt" });
    expect(bestFit(AIRLINE.slice(0, 24))).toMatchObject({ method: "holt-winters" });
  });
});
