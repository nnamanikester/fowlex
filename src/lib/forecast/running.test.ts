import { describe, expect, it } from "vitest";

import { runningTotal } from "./running";

const rows = (values: number[], forecastFrom = values.length) =>
  values.map((kobo, i) => ({ month: `2026-${String(i + 1).padStart(2, "0")}`, kobo, forecast: i >= forecastFrom }));

describe("runningTotal", () => {
  it("adds profit up and finds the month it's all paid back, on the trend", () => {
    const r = runningTotal(rows([-300, -100, 150, 200, 100], 3));
    expect(r.points.map((p) => p.kobo)).toEqual([-300, -400, -250, -50, 50]);
    expect(r.breakEven).toEqual({ month: "2026-05", forecast: true });
  });

  it("takes the last climb back when it dips again", () => {
    expect(runningTotal(rows([-100, 200, -300, 400])).breakEven).toEqual({ month: "2026-04", forecast: false });
    // Still below at the end.
    expect(runningTotal(rows([-100, 200, -300])).breakEven).toBeNull();
  });

  it("says when it's never been below nothing, and nothing with no months", () => {
    expect(runningTotal(rows([0, 100, -50])).breakEven).toBe("since");
    expect(runningTotal([])).toEqual({ points: [], breakEven: null });
  });
});
