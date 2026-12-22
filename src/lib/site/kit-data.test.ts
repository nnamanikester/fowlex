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

describe("the hero's story", () => {
  it("moves the overview by exactly what the morning's log says", async () => {
    const { heroLog } = await import("./kit-data");
    const h = heroLog();
    expect(h.alive.before - h.alive.after).toBe(LOG.deaths);
    expect(h.bags.before - h.bags.after).toBe(LOG.bags);
    expect(h.feedPerBird.after - h.feedPerBird.before).toBeCloseTo((LOG.bags * 25) / h.alive.after, 1);
  });
});

describe("the pay run", () => {
  it("pays each person, each transfer charged as the app charges it", async () => {
    const { PAYROLL } = await import("./kit-data");
    const ngn = defaultSchedule({ countryCode: "NG", currency: "NGN" });
    const fees = PAYROLL.people.reduce((s, p) => {
      const c = chargesFor({ kind: "payout", amount: p.payKobo, schedule: ngn });
      return s + c.paystackFee + c.fowlexCharge;
    }, 0);
    expect(PAYROLL.feesKobo).toBe(fees);
    expect(PAYROLL.totalKobo).toBe(PAYROLL.payKobo + fees);
  });
});

describe("one sale, and the wallet's day", () => {
  it("records the sale everywhere by the same numbers", async () => {
    const { BIG_SALE, WALLET_DAY } = await import("./kit-data");
    const ngn = defaultSchedule({ countryCode: "NG", currency: "NGN" });
    expect(BIG_SALE.totalKobo).toBe(BIG_SALE.birds * BIG_SALE.priceKobo);
    expect(BIG_SALE.alive.before - BIG_SALE.alive.after).toBe(BIG_SALE.birds);
    expect(BIG_SALE.income.after - BIG_SALE.income.before).toBe(BIG_SALE.totalKobo);
    expect(BIG_SALE.payment).toEqual(chargesFor({ kind: "payment", amount: BIG_SALE.totalKobo, schedule: ngn }));
    expect(WALLET_DAY.landed - WALLET_DAY.start).toBe(PAYMENT.net);
    expect(WALLET_DAY.landed - WALLET_DAY.end).toBe(PAYOUT.total);
  });
});

describe("the feature pages' figures", () => {
  it("add up", async () => {
    const { LAYERS, HATCH, DELIVERY, HOUSES } = await import("./kit-data");
    expect(LAYERS.trays * 30 + LAYERS.loose).toBe(LAYERS.eggs);
    expect(LAYERS.rate).toBeCloseTo((LAYERS.eggs / LAYERS.hens) * 100, 1);
    expect(HATCH.fertilePct).toBeCloseTo((HATCH.fertile / HATCH.set) * 100, 1);
    expect(HATCH.day).toBeLessThanOrEqual(HATCH.of);
    expect(DELIVERY.bags - LOG.bags).toBe(STORE.bags);
    expect(HOUSES.filter((h) => h.batch)).toHaveLength(2);
  });
});
