import { describe, expect, it } from "vitest";

import { batchOn, INVOICE, LOG, MONTHS, PAYMENT, PAYOUT, SALE, STORE } from "./kit-data";
import { standardWeight } from "@/lib/batches/kpis";
import { chargesFor, defaultSchedule } from "@/lib/money/charges";

describe("the vector screens' figures", () => {
  it("follow a batch on Ross 308's curve", () => {
    const b = batchOn(26);
    expect(b.weightKg).toBe(standardWeight(26)! / 1000);
    expect(b.alive).toBeLessThan(b.placed);
    expect(batchOn(27).alive).toBeLessThanOrEqual(b.alive);
    expect(batchOn(27).feedPerBirdKg).toBeGreaterThan(b.feedPerBirdKg);
  });

  it("split money exactly as the app does", () => {
    const ngn = defaultSchedule({ countryCode: "NG", currency: "NGN" });
    expect(PAYMENT).toEqual(chargesFor({ kind: "payment", amount: 64_000_000, schedule: ngn }));
    expect(PAYMENT.total).toBe(PAYMENT.amount + PAYMENT.paystackFee);
    expect(PAYOUT.total).toBe(PAYOUT.amount + PAYOUT.paystackFee + PAYOUT.fowlexCharge);
  });

  it("add up", () => {
    expect(SALE.totalKobo).toBe(SALE.birds * SALE.priceKobo);
    expect(INVOICE.totalKobo).toBe(INVOICE.lines.reduce((s, l) => s + l.qty * l.priceKobo, 0));
    expect(STORE.bags).toBe(STORE.bought - LOG.bags);
    expect(STORE.daysLeft).toBe(14);
    expect(MONTHS).toHaveLength(6);
  });
});
