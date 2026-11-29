import { describe, expect, it } from "vitest";

import { channelOf, orderBirds, salesInsights, soldOn } from "./insights";
import { periodRange } from "@/lib/analytics/period";

const TODAY = "2026-11-28";

type Line = { birds: number; weightGrams: number; priceKobo: number; pricing: "perBird" | "perKg" };
const order = (
  o: Partial<{
    customerId: string;
    status: string;
    deliveryDate: string;
    deliveredOn: string | null;
    deliveryKobo: number;
    source: "farm" | "online";
  }>,
  lines: Line[],
) => {
  const deliveryKobo = o.deliveryKobo ?? 0;
  const goods = lines.reduce(
    (n, l) => n + (l.pricing === "perBird" ? l.birds * l.priceKobo : Math.round((l.weightGrams * l.priceKobo) / 1000)),
    0,
  );
  return {
    customerId: "grill",
    status: "delivered",
    deliveryDate: "2026-11-10",
    deliveredOn: null,
    source: "farm" as const,
    ...o,
    deliveryKobo,
    totalKobo: goods + deliveryKobo,
    lines,
  };
};
const perBird = (birds: number, priceKobo = 700_000): Line => ({
  birds,
  weightGrams: 0,
  priceKobo,
  pricing: "perBird",
});
// A per-kg line's weight is all its birds together.
const perKg = (birds: number, kg: number, priceKobo = 300_000): Line => ({
  birds,
  weightGrams: kg * 1000,
  priceKobo,
  pricing: "perKg",
});

const orders = [
  // November: 100 birds to the Grill with ₦10,000 delivery, 50 by weight (110 kg), 3 walk-ins, 2 online.
  order({ deliveryKobo: 1_000_000 }, [perBird(100)]),
  order({ deliveryDate: "2026-11-15", status: "invoiced" }, [perKg(50, 110)]),
  order({ customerId: "walkin", deliveryDate: "2026-11-20" }, [perBird(3, 750_000)]),
  order({ source: "online", deliveryDate: "2026-11-25" }, [perBird(2)]),
  // Booked for the 30th, delivered early on the 26th: it sold on the 26th.
  order({ deliveryDate: "2026-11-30", deliveredOn: "2026-11-26" }, [perBird(10)]),
  // Not sold: still to deliver, or cancelled.
  order({ status: "pending", deliveryDate: "2026-12-02" }, [perBird(40)]),
  order({ status: "cancelled" }, [perBird(500)]),
  // October, for the period before.
  order({ deliveryDate: "2026-10-12" }, [perBird(80, 650_000)]),
];

describe("salesInsights", () => {
  const s = salesInsights(orders, ["walkin"], periodRange("month", TODAY));

  it("counts birds sold this month as the birds on this month's delivered orders (the plan's check)", () => {
    const delivered = orders.filter(
      (o) => ["delivered", "invoiced"].includes(o.status) && soldOn(o).startsWith("2026-11"),
    );
    expect(s.birds).toBe(delivered.reduce((n, o) => n + orderBirds(o), 0));
    expect(s.birds).toBe(165);
    expect(s.orders).toBe(5);
  });

  it("adds up the money, the price a bird and a kg, and compares with the period before", () => {
    // ₦700,000 + ₦10,000 delivery, ₦330,000, ₦22,500, ₦14,000, ₦70,000.
    expect(s.kobo).toBe(71_000_000 + 33_000_000 + 2_250_000 + 1_400_000 + 7_000_000);
    // Delivery charges aren't the birds' price.
    expect(s.perBirdKobo).toBe(Math.round((s.kobo - 1_000_000) / 165));
    expect(s.months[0]).toMatchObject({ month: "2026-11", birds: 165, perKgKobo: 300_000 });
    expect(s).toMatchObject({
      previousBirds: 80,
      previousKobo: 52_000_000,
      previousOrders: 1,
      previousPerBirdKobo: 650_000,
    });
  });

  it("splits by how the order came in, and counts what's still to deliver", () => {
    expect(s.channels).toEqual({
      farm: { orders: 3, birds: 160, kobo: 71_000_000 + 33_000_000 + 7_000_000 },
      online: { orders: 1, birds: 2, kobo: 1_400_000 },
      walkIn: { orders: 1, birds: 3, kobo: 2_250_000 },
    });
    expect(s).toMatchObject({ pendingOrders: 1, pendingBirds: 40, pendingKobo: 28_000_000 });
    expect(channelOf({ source: "farm", customerId: "x" }, new Set())).toBe("farm");
  });

  it("has no price with nothing sold", () => {
    const none = salesInsights([], [], periodRange("3m", TODAY));
    expect(none).toMatchObject({ birds: 0, kobo: 0, perBirdKobo: null, previousPerBirdKobo: null });
    expect(none.months.every((m) => m.perKgKobo === null)).toBe(true);
  });
});
