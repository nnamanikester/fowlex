import { describe, expect, it } from "vitest";

import { eggForecast, feedPerDozen, henDay, layerKpis, standardHenDay } from "./kpis";

/** 1,000 Isa Browns placed on 1 April as day-olds: point of lay at 18 weeks (5 August), laying a year. */
const flock = {
  placedOn: "2026-04-01",
  ageAtPlacementDays: 0,
  pointOfLayAgeDays: 126,
  layWeeks: 52,
  delivered: 1000,
  deadOnArrival: 0,
};
const log = (date: string, eggs: number | null, over: Record<string, unknown> = {}) => ({
  date,
  deaths: 0,
  culls: 0,
  sold: 0,
  feedKg: 110,
  eggs: eggs === null ? null : { collected: eggs, cracked: 0 },
  ...over,
});

describe("hen-day % and feed per dozen (the plan's check)", () => {
  it("works the plan's example by hand", () => {
    // 900 eggs from 1,000 hens is 90%; 110 kg of feed for 75 dozen is 1.47 kg a dozen.
    expect(henDay(900, 1000)).toBe(90);
    expect(feedPerDozen(110, 900)).toBe(1.47);
    expect(henDay(10, 0)).toBeNull();
    expect(feedPerDozen(110, 0)).toBeNull();
  });

  it("counts the hens alive each day, before that day's losses", () => {
    const k = layerKpis(
      flock,
      [
        log("2026-11-01", 900),
        // 10 die on the 2nd: they laid that morning, so the 2nd still counts 1,000 hens.
        log("2026-11-02", 891, { deaths: 10 }),
        log("2026-11-03", 891, { eggs: { collected: 891, cracked: 9 } }),
        // A day before laying was logged (no eggs) doesn't count.
        log("2026-10-31", null),
      ],
      "2026-11-03",
    );
    // (900 + 891 + 891) eggs ÷ (1,000 + 1,000 + 990) hen-days = 89.7%.
    expect(k.henDay).toBe(89.7);
    expect(k.henDayToDate).toBe(89.7);
    // 330 kg while laying for 223.5 dozen.
    expect(k.feedPerDozen).toBe(1.48);
    expect(k).toMatchObject({ eggs: 2682, eggsPerHenHoused: 2.7, crackedPct: 0.3 });
    expect(k.rows.map((r) => r.actual)).toEqual([90, 89.1, 90]);
    // Nearly 31 weeks old on the 3rd: close to the peak, 94.3% on the curve.
    expect(k.standard).toBe(94.3);
  });

  it("shares a week's log over its days", () => {
    const k = layerKpis(flock, [log("2026-11-01", 6300, { endDate: "2026-11-07", feedKg: 770 })], "2026-11-07");
    expect(k.henDay).toBe(90);
    expect(k.rows).toHaveLength(7);
    expect(k.feedPerDozen).toBe(1.47);
  });

  it("knows nothing before the first eggs", () => {
    expect(layerKpis(flock, [], "2026-05-01")).toMatchObject({
      henDay: null,
      standard: null,
      henDayToDate: null,
      feedPerDozen: null,
      eggsPerHenHoused: 0,
      crackedPct: null,
      rows: [],
    });
    expect(layerKpis({ ...flock, delivered: 1, deadOnArrival: 1 }, [], "2026-05-01").eggsPerHenHoused).toBe(0);
  });
});

describe("the laying curve", () => {
  it("climbs from point of lay to a peak, then eases down", () => {
    const at = (weeks: number) => standardHenDay(weeks * 7);
    expect([17, 18, 20, 25, 28, 50, 90, 100].map(at)).toEqual([0, 0, 35, 94, 95, 87, 67, 67]);
    expect(at(20.5)).toBe(50);
    // A flock that starts laying at 20 weeks is on the same curve, two weeks later.
    expect(standardHenDay(22 * 7, 140)).toBe(35);
  });
});

describe("the egg forecast", () => {
  const laying = [log("2026-11-01", 900), log("2026-11-02", 900)];

  it("runs to the end of lay at the flock's own rate, in trays and money", () => {
    const f = eggForecast(flock, laying, 1000, "2026-11-03", 300_000);
    // From 3 November to the end of lay on 4 August 2027, a week at a time.
    expect(f.weeks[0].from).toBe("2026-11-03");
    expect(f.weeks.at(-1)!.from).toBe("2027-08-03");
    expect(f.weeks).toHaveLength(40);
    // Laying 90% where the curve says 94.3%: 5% under it, every week ahead.
    expect(f.ratio).toBe(0.95);
    expect(f.trays).toBe(f.weeks.reduce((n, w) => n + w.trays, 0));
    expect(f.incomeKobo).toBe(f.trays * 300_000);
    expect(f.weeks[0].trays).toBeGreaterThan(200);
    // Fewer eggs as the flock ages.
    expect(f.weeks.at(-2)!.trays).toBeLessThan(f.weeks[0].trays);
    expect(f.dailyLoss).toBe(0.0003);
  });

  it("starts at point of lay for a young flock, keeps the curve without logs, and shows no money without a price", () => {
    const young = eggForecast(flock, [], 1000, "2026-05-01", null);
    expect(young.weeks[0].from).toBe("2026-08-05");
    expect(young.ratio).toBe(1);
    expect(young.incomeKobo).toBeNull();
    expect(young.weeks[0].incomeKobo).toBeNull();
    // Losses taken from the flock's own deaths: 100 of 1,000 over 200 days.
    const lossy = eggForecast(flock, [...laying, log("2026-10-01", null, { deaths: 100 })], 900, "2026-10-18", null);
    expect(lossy.dailyLoss).toBe(0.0005);
    // A flock laying far under the curve is held at half of it.
    expect(eggForecast(flock, [log("2026-11-01", 10)], 1000, "2026-11-01", null).ratio).toBe(0.5);
    // Past the end of lay: nothing to come.
    expect(eggForecast(flock, laying, 1000, "2027-09-01", 300_000)).toMatchObject({
      weeks: [],
      trays: 0,
      incomeKobo: 0,
    });
  });
});
