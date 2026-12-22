// Safe for the browser: data only.
//
// The figures the site's vector screens show (R1), worked out with the app's own rules wherever the
// app has one: a batch on Ross 308's curve (standardWeight, the hero's mortality), money through
// chargesFor on the default schedule, so the site can never show a split the app wouldn't make.

import { standardWeight } from "@/lib/batches/kpis";
import { chargesFor, defaultSchedule } from "@/lib/money/charges";
import { fcrBy, HERO_CHICKS, mortalityBy } from "./batch-curve";

const NGN = defaultSchedule({ countryCode: "NG", currency: "NGN" });

/** One batch, as the batch card and the log show it. */
export function batchOn(day: number) {
  const alive = Math.round(HERO_CHICKS * (1 - mortalityBy(day)));
  const grams = standardWeight(day) ?? 44;
  return {
    code: "B-2026-05",
    house: "House A",
    day,
    placed: HERO_CHICKS,
    alive,
    weightKg: Math.round(grams) / 1000,
    feedPerBirdKg: Math.round(((grams * fcrBy(day)) / 1000) * 100) / 100,
    mortalityPct: Math.round(mortalityBy(day) * 1000) / 10,
  };
}

/** The morning's log: what the farm hand enters. */
export const LOG = { deaths: 3, sick: 1, bags: 12 } as const;

/** A sale on Sell now: 20 birds at the price list's ₦8,000. */
export const SALE = { birds: 20, priceKobo: 800_000, totalKobo: 20 * 800_000 } as const;

/** An invoice for a delivery of 80 birds. */
export const INVOICE = {
  number: "INV-2026-0142",
  customer: "Harbour Grill",
  lines: [{ what: "Live broilers", qty: 80, priceKobo: 800_000 }],
  totalKobo: 80 * 800_000,
} as const;

/** The invoice paid by transfer, and a payout to the feed mill, split as the app splits them. */
export const PAYMENT = chargesFor({ kind: "payment", amount: INVOICE.totalKobo, schedule: NGN });
export const PAYOUT = { to: "Golden Feeds", ...chargesFor({ kind: "payout", amount: 45_000_000, schedule: NGN }) };

/** The store: feed in bags and how long it lasts at the morning's use. */
export const STORE = {
  item: "Finisher feed",
  bags: 168,
  bought: 180,
  perDay: LOG.bags,
  daysLeft: Math.floor(168 / LOG.bags),
};

/** Six months of income and costs (₦ thousands), for the profit chart. */
export const MONTHS = [
  { month: "Jul", income: 9_800, costs: 7_900 },
  { month: "Aug", income: 4_200, costs: 6_100 },
  { month: "Sep", income: 12_600, costs: 8_400 },
  { month: "Oct", income: 6_900, costs: 6_800 },
  { month: "Nov", income: 15_300, costs: 9_100 },
  { month: "Dec", income: 23_700, costs: 12_600 },
] as const;

/** The hero's story (R2): the morning's log on a phone, and what it changes on the owner's laptop. */
export function heroLog(day = 26) {
  const b = batchOn(day);
  const kgUsed = LOG.bags * 25;
  return {
    batch: b,
    who: { hand: "Musa", owner: "You" },
    alive: { before: b.alive + LOG.deaths, after: b.alive },
    /** Feed a bird so far, before and after the morning's 12 bags. */
    feedPerBird: { before: Math.round((b.feedPerBirdKg - kgUsed / b.alive) * 100) / 100, after: b.feedPerBirdKg },
    bags: { before: STORE.bought, after: STORE.bags },
  };
}

/** A month's pay run: each person paid to their bank from the wallet, each transfer with its own fee. */
export const PAYROLL = (() => {
  const people = [
    { name: "Ada", role: "Manager", payKobo: 18_000_000 },
    { name: "Bisi", role: "Sales", payKobo: 11_000_000 },
    { name: "Musa", role: "Farm hand", payKobo: 8_500_000 },
    { name: "Tunde", role: "Farm hand", payKobo: 8_500_000 },
  ];
  const each = people.map((p) => chargesFor({ kind: "payout", amount: p.payKobo, schedule: NGN }));
  const payKobo = people.reduce((s, p) => s + p.payKobo, 0);
  const feesKobo = each.reduce((s, c) => s + c.paystackFee + c.fowlexCharge, 0);
  return { month: "December", people, payKobo, feesKobo, totalKobo: payKobo + feesKobo };
})();

/** "Do it once" (R5): one sale of 200 birds, and everything it records, worked out as the app does. */
export const BIG_SALE = (() => {
  const birds = 200;
  const priceKobo = 800_000;
  const totalKobo = birds * priceKobo;
  const batch = batchOn(42);
  const payment = chargesFor({ kind: "payment", amount: totalKobo, schedule: NGN });
  const incomeBefore = 2_370_000_000;
  return {
    customer: "Harbour Grill",
    birds,
    priceKobo,
    totalKobo,
    invoice: "INV-2026-0143",
    alive: { before: batch.alive, after: batch.alive - birds },
    payment,
    income: { before: incomeBefore, after: incomeBefore + totalKobo },
  };
})();

/** "Your money" (R5): the wallet before, as the invoice lands, and after the feed mill is paid. */
export const WALLET_DAY = (() => {
  const start = 470_000_000;
  const landed = start + PAYMENT.net;
  return { start, landed, end: landed - PAYOUT.total };
})();

/** Layers (R7): a house of hens and a day's eggs, in trays of 30. */
export const LAYERS = (() => {
  const hens = 3_000;
  const eggs = 2_736;
  return {
    house: "House C",
    hens,
    eggs,
    trays: Math.floor(eggs / 30),
    loose: eggs % 30,
    cracked: 6,
    rate: Math.round((eggs / hens) * 1000) / 10,
  };
})();

/** A hatchery's setting (R7): eggs set, the day of 21, and how many were fertile at candling. */
export const HATCH = (() => {
  const set = 4_800;
  const fertile = 4_224;
  return {
    setting: "S-2026-04",
    incubator: "Incubator 1",
    set,
    day: 18,
    of: 21,
    fertile,
    fertilePct: Math.round((fertile / set) * 1000) / 10,
  };
})();

/** Feed into the store (R7): a delivery, then the morning's log taking bags out. */
export const DELIVERY = { from: "Golden Feeds", bags: STORE.bought, item: STORE.item } as const;

/** A farm and its houses (R7): what each house holds, and the batch booked into the empty one. */
export const HOUSES = [
  { name: "House A", holds: 3_000, batch: "B-2026-06", note: "Day 1 · 3,000 chicks" },
  {
    name: "House B",
    holds: 3_500,
    batch: "B-2026-05",
    note: `Day 26 · ${batchOn(26).alive.toLocaleString("en-NG")} birds`,
  },
  { name: "House C", holds: 3_000, batch: null, note: "Cleaned, ready in 6 days" },
] as const;
