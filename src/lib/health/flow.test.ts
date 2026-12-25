import { describe, expect, it } from "vitest";

import {
  dueWords,
  healthOrder,
  type HealthPath,
  healthSentence,
  meatWords,
  NOT_IN_STORE,
  onDay,
  OTHER_VACCINE,
  usualOf,
  vaccineName,
} from "./flow";

const TODAY = "2026-12-20";
const path = (over: Partial<HealthPath> = {}): HealthPath => ({
  fromDose: false,
  kind: null,
  doseKey: null,
  when: null,
  itemId: null,
  hasStock: true,
  knowsWithdrawal: false,
  costAnswered: false,
  costKobo: 0,
  ...over,
});

describe("the health flow's questions", () => {
  it("asks only what happened until it's said, and promises no total", () => {
    expect(healthOrder(path())).toEqual({ order: ["kind"], settled: false });
  });

  it("from a due dose: given?, then the sentence; another day adds the day", () => {
    expect(healthOrder(path({ fromDose: true, kind: "vaccination", doseKey: "ibd-1" }))).toEqual({
      order: ["given"],
      settled: false,
    });
    expect(healthOrder(path({ fromDose: true, kind: "vaccination", doseKey: "ibd-1", when: "today" }))).toEqual({
      order: ["given", "confirm"],
      settled: true,
    });
    expect(healthOrder(path({ fromDose: true, kind: "vaccination", doseKey: "ibd-1", when: "other" })).order).toEqual([
      "given",
      "day",
      "confirm",
    ]);
  });

  it("a vaccine from Add asks which dose first; another vaccine goes like a drug, with no withdrawal asked", () => {
    expect(healthOrder(path({ kind: "vaccination" })).order).toEqual(["kind", "dose"]);
    expect(healthOrder(path({ kind: "vaccination", doseKey: "nd-2", when: "today" })).order).toEqual([
      "kind",
      "dose",
      "given",
      "confirm",
    ]);
    expect(healthOrder(path({ kind: "vaccination", doseKey: OTHER_VACCINE, itemId: "x" })).order).toEqual([
      "kind",
      "dose",
      "item",
      "count",
      "confirm",
    ]);
  });

  it("medicine from the store: which, how much, and the withdrawal only when the item doesn't say", () => {
    expect(healthOrder(path({ kind: "medication" }))).toEqual({ order: ["kind", "item"], settled: false });
    expect(healthOrder(path({ kind: "medication", itemId: "x", knowsWithdrawal: true }))).toEqual({
      order: ["kind", "item", "count", "confirm"],
      settled: true,
    });
    expect(healthOrder(path({ kind: "medication", itemId: "x" })).order).toEqual([
      "kind",
      "item",
      "count",
      "withdrawal",
      "confirm",
    ]);
  });

  it("medicine not in the store: its name and cost, paid only when it cost something", () => {
    const none = path({ kind: "medication", itemId: NOT_IN_STORE });
    expect(healthOrder(none)).toEqual({
      order: ["kind", "item", "name", "cost", "withdrawal", "confirm"],
      settled: false,
    });
    expect(healthOrder({ ...none, costAnswered: true, costKobo: 600_000 })).toEqual({
      order: ["kind", "item", "name", "cost", "paid", "withdrawal", "confirm"],
      settled: true,
    });
    // An empty store isn't asked about.
    expect(healthOrder(path({ kind: "medication", hasStock: false })).order[1]).toBe("name");
  });

  it("the vet: the cost, paid or owed when there was one, and what they said", () => {
    expect(healthOrder(path({ kind: "vet-visit" }))).toEqual({
      order: ["kind", "cost", "note", "confirm"],
      settled: false,
    });
    expect(healthOrder(path({ kind: "vet-visit", costAnswered: true, costKobo: 1 })).order).toEqual([
      "kind",
      "cost",
      "paid",
      "note",
      "confirm",
    ]);
    expect(healthOrder(path({ kind: "vet-visit", costAnswered: true })).settled).toBe(true);
  });
});

describe("the health flow's words", () => {
  it("says days as people do", () => {
    expect(onDay(TODAY, TODAY)).toBe("today");
    expect(onDay("2026-12-19", TODAY)).toBe("yesterday");
    expect(onDay("2026-12-02", TODAY)).toBe("on 2 Dec");
    expect(dueWords(TODAY, TODAY)).toBe("is due today");
    expect(dueWords("2026-12-21", TODAY)).toBe("is due tomorrow");
    expect(dueWords("2026-12-28", TODAY)).toBe("is due on 28 Dec");
    expect(dueWords("2026-12-19", TODAY)).toBe("was due yesterday");
    expect(dueWords("2026-12-17", TODAY)).toBe("was due on 17 Dec");
  });

  it("names a vaccine once", () => {
    expect(vaccineName({ vaccine: "Gumboro (IBD)" })).toBe("Gumboro (IBD) vaccine");
    expect(vaccineName({ vaccine: "Fowl pox vaccine" })).toBe("Fowl pox vaccine");
  });

  it("says the day meat can go after a drug's withdrawal days", () => {
    expect(meatWords(TODAY, 5, TODAY)).toBe("No birds sold for meat for 5 days: they can go for meat from 26 Dec.");
    expect(meatWords(TODAY, 1, TODAY)).toContain("for 1 day:");
    expect(meatWords(TODAY, 0, TODAY)).toBeNull();
  });

  it("takes the newest answer given", () => {
    const events = [{ by: "" }, { by: "Musa" }, { by: "Ada" }];
    expect(usualOf(events, (e) => e.by)).toBe("Musa");
    expect(usualOf([{ by: " " }], (e) => e.by)).toBeNull();
  });

  it("ends each kind on one sentence", () => {
    const base = {
      batchCode: "B-2026-05",
      date: TODAY,
      route: "Drinking water",
      givenBy: "Musa",
      used: null,
      costKobo: 0,
      paid: null,
      notes: "",
    };
    expect(
      healthSentence(
        { ...base, kind: "vaccination", product: "Gumboro (IBD) vaccine", used: "1 vial of IBD vaccine" },
        TODAY,
      ),
    ).toBe(
      "Gumboro (IBD) vaccine given to B-2026-05 today, in drinking water, by Musa. 1 vial of IBD vaccine comes out of the store.",
    );
    expect(
      healthSentence(
        { ...base, kind: "medication", product: "Tylosin", givenBy: "", used: "2 bottles of Tylosin" },
        TODAY,
      ),
    ).toBe("Tylosin given to B-2026-05 today, in drinking water. 2 bottles of Tylosin come out of the store.");
    expect(
      healthSentence({ ...base, kind: "medication", product: "Amprolium", costKobo: 600_000, paid: "later" }, TODAY),
    ).toBe("Amprolium given to B-2026-05 today, in drinking water, by Musa. It cost ₦6,000, still owed.");
    expect(
      healthSentence(
        {
          ...base,
          kind: "vet-visit",
          product: "Dr Bello",
          route: "",
          costKobo: 1_500_000,
          paid: "cash",
          notes: "Coccidiosis.",
        },
        TODAY,
      ),
    ).toBe("The vet (Dr Bello) saw B-2026-05 today and said: “Coccidiosis.” It cost ₦15,000, paid in cash.");
    expect(healthSentence({ ...base, kind: "vet-visit", product: "", costKobo: 100, paid: null }, TODAY)).toBe(
      "The vet saw B-2026-05 today. It cost ₦1, paid.",
    );
  });
});
