import { describe, expect, it } from "vitest";

import { type BatchLine, bestAndWorst, moneyLine, together } from "./together";

const line = (over: Partial<BatchLine> = {}): BatchLine => ({
  id: "a",
  code: "B-2026-01",
  houseName: "House 1",
  phase: "active",
  placedOn: "2026-11-01",
  ageDays: 30,
  placed: 1000,
  liveBirds: 950,
  lost: 50,
  sick: 10,
  diedPct: 5,
  fcr: 1.6,
  weightGrams: 1800,
  targetWeightGrams: 2200,
  money: null,
  ...over,
});

describe("one batch's money", () => {
  it("costs per chick, profit and the price to break even on the birds left", () => {
    expect(moneyLine({ placed: 1000, liveBirds: 950, weightGrams: 1800 }, 2_500_000_00, 50_000_00)).toEqual({
      costKobo: 250_000_000,
      salesKobo: 5_000_000,
      profitKobo: -245_000_000,
      perChickKobo: 250_000,
      breakEvenKobo: 257_900,
      covered: false,
    });
    // Sales have made it all back: no price to aim for.
    expect(moneyLine({ placed: 100, liveBirds: 10, weightGrams: null }, 1_000_000, 1_500_000)).toMatchObject({
      profitKobo: 500_000,
      covered: true,
      breakEvenKobo: null,
    });
    // Nothing spent recorded: nothing to make back, and no cost a chick.
    expect(moneyLine({ placed: 100, liveBirds: 100, weightGrams: null }, 0, 0)).toMatchObject({
      perChickKobo: null,
      breakEvenKobo: null,
      covered: false,
    });
  });
});

describe("all the batches as one", () => {
  it("adds the birds, and works out the death rate over every chick placed", () => {
    const all = together([line(), line({ id: "b", placed: 500, liveBirds: 400, lost: 100, sick: 5 })]);
    expect(all).toEqual({ batches: 2, placed: 1500, liveBirds: 1350, lost: 150, sick: 15, diedPct: 10, money: null });
    expect(together([])).toEqual({ batches: 0, placed: 0, liveBirds: 0, lost: 0, sick: 0, diedPct: null, money: null });
  });

  it("costs a chick over the batches with costs, and breaks even over every bird left", () => {
    const a = line({
      money: moneyLine({ placed: 1000, liveBirds: 950, weightGrams: null }, 3_000_000_00, 1_000_000_00),
    });
    const b = line({
      id: "b",
      placed: 500,
      liveBirds: 500,
      money: moneyLine({ placed: 500, liveBirds: 500, weightGrams: null }, 1_000_000_00, 0),
    });
    // A batch with no costs recorded doesn't make the others' chicks look cheaper.
    const c = line({
      id: "c",
      placed: 2000,
      liveBirds: 2000,
      money: moneyLine({ placed: 2000, liveBirds: 2000, weightGrams: null }, 0, 0),
    });
    expect(together([a, b, c]).money).toEqual({
      costKobo: 400_000_000,
      salesKobo: 100_000_000,
      profitKobo: -300_000_000,
      perChickKobo: 266_667,
      toCoverKobo: 300_000_000,
      // ₦3,000,000 over 3,450 birds, rounded up to the naira.
      breakEvenKobo: 87_000,
      covered: false,
    });
    // Money only when every batch has it (those who don't see money get none).
    expect(together([a, line({ id: "d" })]).money).toBeNull();
  });

  it("says when sales have made it all back", () => {
    const paid = line({ money: moneyLine({ placed: 10, liveBirds: 5, weightGrams: null }, 100_00, 500_00) });
    expect(together([paid]).money).toMatchObject({ covered: true, breakEvenKobo: null, profitKobo: 40_000 });
  });
});

describe("best and worst", () => {
  const three = [
    line({ id: "a", diedPct: 2, fcr: 1.5, weightGrams: 2000 }),
    line({ id: "b", diedPct: 8, fcr: 1.9, weightGrams: 1500 }),
    line({ id: "c", diedPct: 4, fcr: null, weightGrams: 2200 }),
  ];
  it("points at either end, the right way round for each number", () => {
    expect(bestAndWorst(three, "diedPct")).toEqual({ best: "a", worst: "b" });
    // More weight (against the target) is better.
    expect(bestAndWorst(three, "weight")).toEqual({ best: "c", worst: "b" });
  });

  it("says nothing with fewer than three that have it, or when they're all the same", () => {
    expect(bestAndWorst(three, "fcr")).toBeNull();
    expect(bestAndWorst(three.slice(0, 2), "diedPct")).toBeNull();
    expect(
      bestAndWorst(
        three.map((b) => ({ ...b, diedPct: 3 })),
        "diedPct",
      ),
    ).toBeNull();
    expect(bestAndWorst(three, "profit")).toBeNull();
  });

  it("ranks cost a chick and profit when money is there", () => {
    const priced = three.map((b, i) => ({
      ...b,
      money: moneyLine({ placed: 1000, liveBirds: 900, weightGrams: null }, (i + 1) * 100_000_00, 150_000_00),
    }));
    expect(bestAndWorst(priced, "perChick")).toEqual({ best: "a", worst: "c" });
    expect(bestAndWorst(priced, "profit")).toEqual({ best: "a", worst: "c" });
  });
});
