import { describe, expect, it } from "vitest";

import {
  addSentence,
  amountWords,
  countOrder,
  countSentence,
  differenceOf,
  kindOf,
  moveSentence,
  nb,
  onDay,
  openingSentence,
  reviewOrder,
  reviewSentence,
  unitFor,
  useSentence,
} from "./flow";
import { validateItem } from "./rules";

const TODAY = "2026-12-24";

describe("adding an item: the unit follows the kind", () => {
  it("knows the kind a name says", () => {
    expect(kindOf("Starter feed")).toBe("feed");
    expect(kindOf("Layer mash")).toBe("feed");
    expect(kindOf("Gumboro vaccine")).toBe("vaccine");
    expect(kindOf("Lasota")).toBe("vaccine");
    expect(kindOf("Amprolium")).toBe("medication");
    expect(kindOf("Multivitamin")).toBe("medication");
    expect(kindOf("Wood shavings")).toBe("litter");
    expect(kindOf("Charcoal")).toBe("fuel");
    expect(kindOf("Diesel")).toBe("fuel");
    expect(kindOf("Izal")).toBe("disinfectant");
    expect(kindOf("Egg crates")).toBe("packaging");
    expect(kindOf("Bell drinkers")).toBe("equipment");
    expect(kindOf("Something")).toBeNull();
  });

  it("counts feed in 25 kg bags, litter and charcoal in bags, liquids by the litre", () => {
    expect(unitFor("feed")).toEqual({ unit: "bag", unitKg: 25 });
    expect(unitFor("litter")).toEqual({ unit: "bag", unitKg: null });
    expect(unitFor("fuel", "Charcoal")).toEqual({ unit: "bag", unitKg: null });
    expect(unitFor("fuel", "Diesel")).toEqual({ unit: "litre", unitKg: null });
    expect(unitFor("fuel")).toEqual({ unit: "bag", unitKg: null });
    expect(unitFor("medication").unit).toBe("sachet");
    expect(unitFor("vaccine").unit).toBe("vial");
    expect(unitFor("disinfectant").unit).toBe("litre");
    expect(unitFor("eggs").unit).toBe("tray");
    expect(unitFor("chicks").unit).toBe("bird");
    expect(unitFor("packaging").unit).toBe("piece");
    // Every kind's unit makes a valid item.
    for (const k of ["feed", "medication", "vaccine", "litter", "fuel", "disinfectant", "packaging", "other"] as const)
      expect(validateItem({ name: "Thing", category: k, ...unitFor(k), reorderLevel: null, notes: "" })).toEqual({});
  });

  it("says what will be added in one sentence", () => {
    expect(addSentence({ name: " Starter feed ", category: "feed", unit: "bag", unitKg: 25, reorderLevel: null })).toBe(
      "Starter feed goes in the store as feed, counted in 25 kg bags.",
    );
    expect(addSentence({ name: "Lasota", category: "vaccine", unit: "vial", unitKg: null, reorderLevel: 2 })).toBe(
      "Lasota goes in the store as vaccines, counted in vials. Fowlex says when it's below 2 vials.",
    );
    expect(addSentence({ name: "Feed", category: "feed", unit: "kg", unitKg: null, reorderLevel: 2.5 })).toBe(
      "Feed goes in the store as feed, counted in kg. Fowlex says when it's below 2.5 kg.",
    );
  });
});

describe("the words", () => {
  it("keeps codes whole, and says days and amounts as people do", () => {
    expect(nb("B-2026-05")).toBe("B‑2026‑05");
    expect(onDay(TODAY, TODAY)).toBe("today");
    expect(onDay("2026-12-23", TODAY)).toBe("yesterday");
    expect(onDay("2026-12-20", TODAY)).toBe("on 20 Dec");
    expect(amountWords(2.75, "bag")).toBe("2¾ bags");
    expect(amountWords(0.5, "bag")).toBe("half a bag");
    expect(amountWords(1, "bag")).toBe("1 bag");
    expect(amountWords(6, "sachet")).toBe("6 sachets");
    expect(differenceOf(8.375, 10)).toBe(-1.625);
  });
});

describe("counting one item", () => {
  it("asks where the extra came from only when there's more, and what it cost only when bought", () => {
    expect(countOrder({ counted: false, difference: 0, extra: null })).toEqual({ order: ["count"], settled: false });
    expect(countOrder({ counted: true, difference: -2, extra: null })).toEqual({
      order: ["count", "confirm"],
      settled: true,
    });
    expect(countOrder({ counted: true, difference: 0, extra: null }).order).toEqual(["count", "confirm"]);
    expect(countOrder({ counted: true, difference: 2, extra: null })).toEqual({
      order: ["count", "extra"],
      settled: false,
    });
    expect(countOrder({ counted: true, difference: 2, extra: "bought" }).order).toEqual([
      "count",
      "extra",
      "cost",
      "paid",
      "confirm",
    ]);
    expect(countOrder({ counted: true, difference: 2, extra: "miscounted" }).order).toEqual([
      "count",
      "extra",
      "confirm",
    ]);
  });

  it("ends on one sentence for each answer", () => {
    const base = { name: "Starter feed", unit: "bag", costKobo: null, paid: null, extra: null, date: TODAY } as const;
    expect(countSentence({ ...base, counted: 12, difference: 0 }, TODAY)).toBe(
      "Counted 12 bags of Starter feed today, just what the store shows. Nothing changes.",
    );
    expect(countSentence({ ...base, counted: 9.5, difference: -2.5 }, TODAY)).toBe(
      "Counted 9½ bags of Starter feed today: 2½ bags fewer than the store showed, so they come off stock as used.",
    );
    expect(countSentence({ ...base, counted: 0, difference: -3 }, TODAY)).toBe(
      "Found no Starter feed in the store today: 3 bags fewer than the store showed, so they come off stock as used.",
    );
    expect(
      countSentence(
        { ...base, counted: 14, difference: 2, extra: "bought", costKobo: 3_600_000, paid: "cash", date: "2026-12-23" },
        TODAY,
      ),
    ).toBe(
      "Counted 14 bags of Starter feed yesterday: 2 bags more than the store showed, bought for ₦36,000, paid in cash. It goes into spending.",
    );
    expect(countSentence({ ...base, counted: 14, difference: 2, extra: "miscounted" }, TODAY)).toBe(
      "Counted 14 bags of Starter feed today: 2 bags more than the store showed, miscounted before. The stock is put right with no spending.",
    );
  });

  it("says opening stock, use and moves plainly", () => {
    expect(
      openingSentence(
        { name: "Starter feed", unit: "bag", count: 12, costKobo: 21_600_000, paid: "later", date: "2026-12-20" },
        TODAY,
      ),
    ).toBe(
      "12 bags of Starter feed on the shelf (bought on 20 Dec), bought for ₦216,000, still owed. It goes into spending, so the books add up.",
    );
    expect(
      openingSentence({ name: "Izal", unit: "litre", count: 2, costKobo: 0, paid: "cash", date: TODAY }, TODAY),
    ).toBe(
      "2 litres of Izal on the shelf, which cost nothing, paid in cash. It goes into spending, so the books add up.",
    );
    expect(
      useSentence({ name: "Starter feed", unit: "bag", count: 2, batchCode: "B-2026-05", date: TODAY }, TODAY),
    ).toBe("Used 2 bags of Starter feed for B‑2026‑05 today.");
    expect(useSentence({ name: "Izal", unit: "litre", count: 1, batchCode: null, date: TODAY }, TODAY)).toBe(
      "Used 1 litre of Izal for the whole farm today.",
    );
    expect(
      moveSentence(
        { name: "Starter feed", unit: "bag", count: 5, farm: "North farm", date: TODAY, valueKobo: 9_000_000 },
        TODAY,
      ),
    ).toBe(
      "Move 5 bags of Starter feed to North farm today, about ₦90,000 of stock. They go at what they cost; nothing is added to spending.",
    );
    expect(
      moveSentence({ name: "Izal", unit: "litre", count: 1, farm: "North farm", date: TODAY, valueKobo: null }, TODAY),
    ).toBe("Move 1 litre of Izal to North farm today. It goes at what it cost; nothing is added to spending.");
  });
});

describe("checking a store count", () => {
  const extras = {
    s: { extra: "bought", costKobo: 400_000, paidBy: "cash" },
    v: { extra: "miscounted", costKobo: null, paidBy: null },
  } as const;

  it("asks for each extra in turn, and promises a total only once every path is known", () => {
    expect(reviewOrder({ decision: null, gains: ["s"], extras: {} })).toEqual({ order: ["decide"], settled: false });
    expect(reviewOrder({ decision: "discard", gains: ["s"], extras: {} })).toEqual({
      order: ["decide", "confirm"],
      settled: true,
    });
    expect(reviewOrder({ decision: "apply", gains: [], extras: {} })).toEqual({
      order: ["decide", "confirm"],
      settled: true,
    });
    expect(
      reviewOrder({
        decision: "apply",
        gains: ["s", "v"],
        extras: { s: { extra: null, costKobo: null, paidBy: null } },
      }),
    ).toEqual({ order: ["decide", "extra:s"], settled: false });
    expect(reviewOrder({ decision: "apply", gains: ["s", "v"], extras })).toEqual({
      order: ["decide", "extra:s", "cost:s", "paid:s", "extra:v", "confirm"],
      settled: true,
    });
  });

  it("says what the check will do", () => {
    const lines = [
      { itemId: "f", name: "Starter feed", unit: "bag", difference: -1.625 },
      { itemId: "s", name: "Wood shavings", unit: "bag", difference: 2 },
      { itemId: "v", name: "Virkon S", unit: "sachet", difference: 1 },
      { itemId: "d", name: "Diesel", unit: "litre", difference: 0 },
    ];
    const at = { who: "Tunde", date: "2026-12-07", today: TODAY, lines, extras };
    expect(reviewSentence({ ...at, decision: "apply" })).toBe(
      "Put the stock right from Tunde's count of 7 Dec: Starter feed down about 1¾ bags, used; Wood shavings up 2 bags, bought for ₦4,000, paid in cash; Virkon S up 1 sachet, miscounted before.",
    );
    expect(reviewSentence({ ...at, decision: "discard" })).toBe(
      "Throw away Tunde's count of 7 Dec. Nothing in stock changes.",
    );
    expect(reviewSentence({ ...at, who: "", lines: [lines[3]], decision: "apply" })).toBe(
      "Someone's count of 7 Dec matches what the store shows. Nothing in stock changes.",
    );
  });
});
