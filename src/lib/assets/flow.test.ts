import { describe, expect, it } from "vitest";

import {
  disposeOrder,
  disposeSentence,
  equipmentOrder,
  equipmentSentence,
  kindWords,
  lifeChoices,
  lifeWords,
  monthlyOf,
} from "./flow";
import { DEFAULT_LIFE, depreciationFor } from "./rules";

const TODAY = "2026-12-24";

describe("equipment bought, as questions", () => {
  it("offers the kind's usual life first, then the common ones", () => {
    expect(lifeChoices("generator")).toEqual([24, 12, 36, 60, 120]);
    expect(lifeChoices("building")).toEqual([120, 12, 24, 36, 60]);
    expect(lifeChoices("other")[0]).toBe(DEFAULT_LIFE.other);
    expect([lifeWords(12), lifeWords(24), lifeWords(18)]).toEqual(["1 year", "2 years", "18 months"]);
  });

  it("costs the farm what its depreciation does each month", () => {
    expect(monthlyOf(60_000_000, 0, 24)).toBe(2_500_000);
    expect(monthlyOf(60_000_000, 0, 24)).toBe(
      depreciationFor(
        { costKobo: 60_000_000, salvageKobo: 0, purchasedOn: "2026-12-01", usefulLifeMonths: 24 },
        "2026-12",
      ),
    );
    expect(monthlyOf(1_000, 2_000, 12)).toBe(0);
    expect(monthlyOf(1_000, 0, 0)).toBe(0);
  });

  it("asks a name only for something other, and a supplier only with some saved", () => {
    expect(equipmentOrder({ kind: null, suppliers: true })).toEqual({ order: ["kind"], settled: false });
    expect(equipmentOrder({ kind: "generator", suppliers: false })).toEqual({
      order: ["kind", "cost", "life", "paid", "day", "confirm"],
      settled: true,
    });
    expect(equipmentOrder({ kind: "other", suppliers: true }).order).toEqual([
      "kind",
      "name",
      "cost",
      "life",
      "supplier",
      "paid",
      "day",
      "confirm",
    ]);
  });

  it("ends on one sentence, with what it costs a month", () => {
    const base = { costKobo: 60_000_000, salvageKobo: 0, months: 24, from: "", paid: "paid in cash", date: TODAY };
    expect(equipmentSentence({ ...base, kind: "generator", name: "Generator" }, TODAY)).toBe(
      "Bought a generator for ₦600,000 today, paid in cash. It costs the farm ₦25,000 a month for 2 years.",
    );
    expect(
      equipmentSentence(
        { ...base, kind: "generator", name: "Perkins 20 kVA", from: "Agro Tools", date: "2026-12-20" },
        TODAY,
      ),
    ).toBe(
      "Bought a generator (Perkins 20 kVA) from Agro Tools for ₦600,000 on 20 Dec, paid in cash. It costs the farm ₦25,000 a month for 2 years.",
    );
    expect(kindWords("incubator")).toBe("an incubator");
    expect(kindWords("drinkers")).toBe("drinkers");
    expect(kindWords("brooders")).toBe("brooders and heaters");
    expect(kindWords("building")).toBe("building work");
    expect(kindWords("other")).toBe("equipment");
  });
});

describe("equipment sold or scrapped", () => {
  it("asks what it sold for only when sold", () => {
    expect(disposeOrder(null)).toEqual({ order: ["what"], settled: false });
    expect(disposeOrder("sold").order).toEqual(["what", "price", "day", "confirm"]);
    expect(disposeOrder("scrapped").order).toEqual(["what", "day", "confirm"]);
  });

  it("says when it stops costing the farm", () => {
    expect(
      disposeSentence({ name: "Perkins generator", status: "sold", proceedsKobo: 15_000_000, date: TODAY }, TODAY),
    ).toBe("Sold Perkins generator for ₦150,000 today. It stops costing the farm after December.");
    expect(
      disposeSentence({ name: "Old drinkers", status: "scrapped", proceedsKobo: 0, date: "2026-11-30" }, TODAY),
    ).toBe("Old drinkers scrapped on 30 Nov. It stops costing the farm after November.");
  });
});
