import { describe, expect, it } from "vitest";

import {
  bagCount,
  bagLevelLabel,
  bagPartWords,
  bagWords,
  bagPart,
  bags,
  bagsUsed,
  kgFromBags,
  levelBefore,
  suggestedFeed,
  trays,
  validateLog,
} from "./rules";

const TODAY = "2026-11-26";
const good = {
  batchId: "b1",
  date: TODAY,
  deaths: 3,
  sick: 2,
  culls: 1,
  feedKg: 87.5,
  feedSource: "kg",
  feedType: "Starter",
  waterLitres: 160,
  avgWeightGrams: 1200,
  notes: "",
};

describe("log rules", () => {
  it("suggests the feed for the age, and counts bags", () => {
    expect([0, 10, 11, 21, 22, 28, 29].map(suggestedFeed)).toEqual([
      "Pre-starter",
      "Pre-starter",
      "Starter",
      "Starter",
      "Grower",
      "Grower",
      "Finisher",
    ]);
    expect(bags(87.5)).toBe("3.5 bags");
    expect(bags(25)).toBe("1 bag");
  });

  it("accepts a good log, and one with nothing to report", () => {
    expect(validateLog(good, { today: TODAY, placedOn: "2026-11-02", aliveBefore: 1000 })).toEqual({});
    expect(
      validateLog(
        { ...good, deaths: 0, culls: 0, feedKg: 0, waterLitres: null, avgWeightGrams: null },
        { today: TODAY },
      ),
    ).toEqual({});
  });

  it.each([
    ["batchId", ""],
    ["date", "2026-11-27"],
    ["date", "2026-11-01"],
    ["date", "yesterday"],
    ["deaths", -1],
    ["culls", 1.5],
    ["sick", "4"],
    ["feedSource", "scoops"],
    ["entry", "quick"],
    ["feedKg", -2],
    ["feedKg", 12.25],
    ["waterLitres", -1],
    ["avgWeightGrams", 10],
    ["avgWeightGrams", 9000],
    ["notes", "x".repeat(501)],
  ])("refuses %s = %j", (field, value) => {
    expect(validateLog({ ...good, [field]: value }, { today: TODAY, placedOn: "2026-11-02" })).toHaveProperty(field);
  });

  it("won't remove more birds than are left, or have more sick than are alive", () => {
    const errors = validateLog({ ...good, deaths: 6, culls: 4 }, { today: TODAY, aliveBefore: 9 });
    expect(errors.deaths).toBe("Only 9 birds were left; deaths and culls add up to 10.");
    // Sick birds are still alive: up to what's left after the deaths and culls.
    expect(validateLog({ ...good, deaths: 5, culls: 3, sick: 1 }, { today: TODAY, aliveBefore: 9 })).toEqual({});
    expect(validateLog({ ...good, deaths: 5, culls: 3, sick: 2 }, { today: TODAY, aliveBefore: 9 }).sick).toBe(
      "Only 1 birds are left to fall sick.",
    );
  });

  it("counts feed by bags: opened, and the open bag's level before and after", () => {
    expect(bagsUsed({ before: 0.5, opened: 2, after: 0.25 })).toBe(2.25);
    expect(kgFromBags(2.25, 25)).toBe(56.3);
    expect(kgFromBags(1, 50)).toBe(50);
    expect([0, 0.25, 0.5, 1, 2.25, 3.75].map((n) => bagCount(n))).toEqual([
      "No feed",
      "¼ bag",
      "½ bag",
      "1 bag",
      "2¼ bags",
      "3¾ bags",
    ]);

    const byBags = { ...good, feedSource: "bags", feedKg: 0, feedBags: 2, bagLeftBefore: 0.5, bagLeft: 0.25 };
    expect(validateLog(byBags, { today: TODAY })).toEqual({});
    expect(validateLog({ ...byBags, feedBags: 0, bagLeft: 0.5 }, { today: TODAY })).toEqual({});
    // More in the bag now than before, with nothing opened: someone added feed.
    expect(validateLog({ ...byBags, feedBags: 0, bagLeft: 0.75 }, { today: TODAY }).bagLeft).toMatch(
      /^That's more than was in the bag before/,
    );
    expect(validateLog({ ...byBags, feedBags: -1 }, { today: TODAY })).toHaveProperty("feedBags");
    expect(validateLog({ ...byBags, feedBags: 1.5 }, { today: TODAY })).toHaveProperty("feedBags");
    // Levels are sixteenths, judged by eye: each quarter in four.
    expect(validateLog({ ...byBags, bagLeft: 0.3 }, { today: TODAY })).toHaveProperty("bagLeft");
    expect(validateLog({ ...byBags, bagLeft: 1.25 }, { today: TODAY })).toHaveProperty("bagLeft");
    expect(validateLog({ ...byBags, bagLeftBefore: 7 / 16, bagLeft: 3 / 16 }, { today: TODAY })).toEqual({});
    expect(validateLog({ ...byBags, bagLeftBefore: null }, { today: TODAY })).toHaveProperty("bagLeftBefore");
    // The kg box isn't checked when bags are counted: the server works the kg out.
    expect(validateLog({ ...byBags, feedKg: -5 }, { today: TODAY })).toEqual({});
  });

  it("says parts of a bag in plain fractions, to the sixteenth", () => {
    expect([1 / 16, 2 / 16, 3 / 16, 4 / 16, 6 / 16, 8 / 16, 12 / 16, 15 / 16, 0, 1].map(bagPart)).toEqual([
      "1/16",
      "⅛",
      "3/16",
      "¼",
      "⅜",
      "½",
      "¾",
      "15/16",
      "",
      "",
    ]);
    expect([1 + 3 / 16, 2 + 6 / 16, 1 / 16].map((n) => bagCount(n))).toEqual(["1 3/16 bags", "2⅜ bags", "1/16 bag"]);
    // Nothing: said the caller's way.
    expect(bagCount(0, "")).toBe("");
  });

  it("says bags the way people do: to the nearest quarter, with about when it isn't exact", () => {
    expect([0, 1, 0.5, 0.25, 0.75, 2, 2.25, 13 + 13 / 16, 1 / 16, 0.5 + 1 / 16].map((n) => bagWords(n))).toEqual([
      "No feed",
      "a full bag",
      "half a bag",
      "¼ bag",
      "¾ bag",
      "2 bags",
      "2¼ bags",
      "about 13¾ bags",
      "a little, under ¼ bag",
      "about half a bag",
    ]);
    expect(bagWords(0, "")).toBe("");
    expect([0, 1 / 16, 0.25, 0.5, 3 / 16, 9 / 16, 15 / 16, 1].map(bagLevelLabel)).toEqual([
      "Empty",
      "Nearly empty",
      "¼ left",
      "Half left",
      "About ¼ left",
      "About half left",
      "Nearly full",
      "Full",
    ]);
    expect([0, 1 / 16, 0.25, 0.5, 11 / 16, 15 / 16].map(bagPartWords)).toEqual([
      "",
      "a little",
      "¼",
      "half",
      "about ¾",
      "nearly a full bag",
    ]);
  });

  it("finds where the last log counted by bags left the bag", () => {
    const marks = [
      { batchId: "a", date: "2026-11-10", endDate: "2026-11-16", bagLeft: 0.5 },
      { batchId: "a", date: "2026-11-17", endDate: null, bagLeft: 0.25 },
      { batchId: "b", date: "2026-11-20", endDate: null, bagLeft: 1 },
    ];
    expect(levelBefore(marks, "a", "2026-11-18")).toBe(0.25);
    // A log for an earlier day starts from the log before it, not the latest.
    expect(levelBefore(marks, "a", "2026-11-17")).toBe(0.5);
    expect(levelBefore(marks, "a", "2026-11-16")).toBeNull();
    expect(levelBefore(marks, "c", TODAY)).toBeNull();
  });
});

describe("eggs", () => {
  it("counts eggs in trays of 30", () => {
    expect([0, 1, 25, 30, 31, 900, 914].map(trays)).toEqual([
      "0 eggs",
      "1 egg",
      "25 eggs",
      "1 tray",
      "1 tray and 1 egg",
      "30 trays",
      "30 trays and 14 eggs",
    ]);
  });
});
