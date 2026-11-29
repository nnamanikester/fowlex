import { describe, expect, it } from "vitest";

import { sparkShape } from "./sparkline";

const ys = (values: number[]) => sparkShape(values).points.map((p) => Number(p.split(",")[1]));

describe("sparkShape", () => {
  it("spans the box from the lowest value to the highest, resting on the bottom", () => {
    expect(sparkShape([0, 50, 100])).toEqual({ points: ["0.00,30.00", "50.00,17.00", "100.00,4.00"], floor: "32" });
  });

  it("keeps a loss inside the box, with the fill on the zero line", () => {
    const shape = sparkShape([0, 0, -9_429_166]);
    expect(ys([0, 0, -9_429_166])).toEqual([4, 4, 30]);
    expect(shape.floor).toBe("4.00");
    for (const y of ys([5_000_000, -2_000_000, 1_000_000, -9_429_166])) {
      expect(y).toBeGreaterThanOrEqual(4);
      expect(y).toBeLessThanOrEqual(30);
    }
  });

  it("lies flat at the bottom when everything is zero", () => {
    expect(ys([0, 0, 0])).toEqual([30, 30, 30]);
  });
});
