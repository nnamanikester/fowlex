import { describe, expect, it } from "vitest";

import {
  askedInLog,
  CATEGORIES,
  COMMON_ITEMS,
  COUNTED_CATEGORIES,
  nameKey,
  quantity,
  tidyName,
  TRACKING_WORDS,
  trackingOf,
  USE_OF,
  validateItem,
} from "./rules";

const good = { name: "Starter feed", category: "feed", unit: "bag", unitKg: 25, reorderLevel: 10, notes: "" };

describe("inventory item rules", () => {
  it("accepts a 25 kg bag of starter feed, and every common item", () => {
    expect(validateItem(good)).toEqual({});
    for (const item of COMMON_ITEMS) expect(validateItem(item)).toEqual({});
    expect(validateItem({ ...good, unit: "kg", unitKg: null })).toEqual({});
    expect(validateItem({ ...good, category: "fuel", unit: "litre", unitKg: null, reorderLevel: null })).toEqual({});
  });

  it("takes a withdrawal period for drugs and vaccines only, in whole days up to 90", () => {
    const drug = {
      name: "Amprolium",
      category: "medication",
      unit: "sachet",
      unitKg: null,
      reorderLevel: null,
      notes: "",
    };
    expect(validateItem({ ...drug, withdrawalDays: 5 })).toEqual({});
    expect(validateItem({ ...drug, category: "vaccine", withdrawalDays: 0 })).toEqual({});
    expect(validateItem({ ...drug, withdrawalDays: null })).toEqual({});
    for (const days of [-1, 1.5, 91, "5"])
      expect(validateItem({ ...drug, withdrawalDays: days }).withdrawalDays).toBe(
        "Enter the days from the label, 0 to 90, or leave it empty.",
      );
    expect(validateItem({ ...good, withdrawalDays: 3 }).withdrawalDays).toBe(
      "Only drugs and vaccines have a withdrawal period.",
    );
  });

  it.each([
    ["name", ""],
    ["name", "x".repeat(61)],
    ["category", "gold"],
    ["unit", "tonne"],
    ["unitKg", 0],
    ["unitKg", 1001],
    ["unitKg", "25"],
    ["reorderLevel", -1],
    ["reorderLevel", "ten"],
    ["notes", "x".repeat(501)],
    ["notes", 4],
  ])("refuses %s = %j", (field, value) => {
    expect(validateItem({ ...good, [field]: value })).toHaveProperty(field);
  });

  it("needs the kg in a bag of feed, so daily logs can take it off stock", () => {
    expect(validateItem({ ...good, unitKg: null })).toHaveProperty("unitKg");
  });

  it("tidies names, matches them loosely and writes quantities", () => {
    expect(tidyName("  Starter   feed ")).toBe("Starter feed");
    expect(nameKey("Starter  FEED")).toBe("starter feed");
    expect(quantity(1, "bag")).toBe("1 bag");
    expect(quantity(3.456, "bag")).toBe("3.46 bags");
    expect(quantity(20, "kg")).toBe("20 kg");
    expect(quantity(2, "bird")).toBe("2 birds");
    expect(quantity(1200, "litre")).toBe("1,200 litres");
  });

  it("counts the everyday things, gives drugs and vaccines through a batch, and keeps the rest as they are", () => {
    expect(COUNTED_CATEGORIES).toEqual(["feed", "litter", "disinfectant", "fuel", "packaging", "other"]);
    expect(CATEGORIES.filter((c) => USE_OF[c] === "batch")).toEqual(["medication", "vaccine"]);
    expect(CATEGORIES.filter((c) => USE_OF[c] === "kept")).toEqual(["eggs", "chicks", "equipment"]);
    expect(trackingOf({ category: "feed" })).toBe("count");
    expect(trackingOf({ category: "fuel", logDaily: true })).toBe("log");
    // Only a counted kind can be logged every day.
    expect(trackingOf({ category: "vaccine", logDaily: true })).toBe("batch");
    expect(trackingOf({ category: "equipment", logDaily: true })).toBe("kept");
    for (const t of ["count", "log", "batch", "kept"] as const) expect(TRACKING_WORDS[t]).toBeTruthy();

    // The daily log asks for what's logged every day, and small equipment as before; never feed
    // (it has its own question), drugs, vaccines or anything counted.
    expect(askedInLog({ category: "litter", logDaily: true })).toBe(true);
    expect(askedInLog({ category: "equipment" })).toBe(true);
    expect(askedInLog({ category: "litter" })).toBe(false);
    expect(askedInLog({ category: "feed", logDaily: true })).toBe(false);
    expect(askedInLog({ category: "medication" })).toBe(false);

    expect(validateItem({ ...good, logDaily: true })).toEqual({});
    expect(validateItem({ ...good, logDaily: "yes" }).logDaily).toBe(
      "Choose whether it's counted or logged every day.",
    );
    expect(validateItem({ ...good, category: "vaccine", unitKg: null, logDaily: true }).logDaily).toMatch(
      /health record/,
    );
    expect(validateItem({ ...good, category: "eggs", unit: "tray", unitKg: null, logDaily: true }).logDaily).toMatch(
      /Only feed/,
    );
  });
});
