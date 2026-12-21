import { Types } from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  bucketsOf,
  companyMetrics,
  dealIn,
  endOfDay,
  isMetricKey,
  MONEY_METRICS,
  metricsFor,
  seesMoney,
  startOfDay,
} from "./metrics";
import { takeMetricSnapshot } from "./snapshots";
import { defaultMetricOf } from "./dashboard-keys";
import { customRange, periodRange } from "@/lib/analytics/period";
import { listSubscriptions, monthlyKobo } from "@/lib/billing/admin";
import { priceOf } from "@/lib/billing/price";
import { today as lagosToday } from "@/lib/dates";
import { createBusiness } from "@/lib/businesses/service";
import { createPlan, type PlanView } from "@/lib/plans/service";
import { credit } from "@/lib/wallets/ledger";
import { businessWallet, platformWallet } from "@/lib/wallets/service";
import { BillingPaymentModel } from "@/models/billing-payment";
import { DealModel } from "@/models/deal";
import { MetricSnapshotModel } from "@/models/metric-snapshot";
import { SubscriptionModel } from "@/models/subscription";
import { setupTestDb } from "@/test/db";

setupTestDb();
afterEach(() => vi.useRealTimers());

const NG = { countryCode: "NG", currency: "NGN" };
const at = (iso: string) => new Date(iso);
/** Runs `fn` as if it were `iso` (only the clock moves). */
async function on<T>(iso: string, fn: () => Promise<T>): Promise<T> {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at(iso));
  try {
    return await fn();
  } finally {
    vi.useRealTimers();
  }
}

async function plans() {
  const starter = await createPlan({
    name: "Starter",
    monthlyKobo: 2_500_000,
    yearlyKobo: 25_000_000,
    farmsIncluded: 1,
    extraFarmKobo: 1_000_000,
    limits: { team: 5, houses: 10, active_batches: 10 },
    features: [],
  });
  const growth = await createPlan({
    name: "Growth",
    monthlyKobo: 5_000_000,
    yearlyKobo: 50_000_000,
    farmsIncluded: 2,
    extraFarmKobo: 1_500_000,
    limits: { team: 20, houses: 50, active_batches: 50 },
    features: [],
  });
  return { starter, growth };
}

type SubFields = Partial<{
  status: string;
  interval: "monthly" | "yearly";
  farmsPaidFor: number;
  pausedAt: Date;
  cancelledAt: Date;
  trialEndsAt: Date;
  pastDueSince: Date;
  statusChangedAt: Date;
}>;
async function subscribed(name: string, plan: PlanView, fields: SubFields = {}) {
  const business = await createBusiness({ name });
  // Written as the database has them, whatever the status.
  await SubscriptionModel.collection.insertOne({
    businessId: business._id,
    planId: new Types.ObjectId(plan.id),
    interval: "monthly",
    farmsPaidFor: 1,
    status: "active",
    createdAt: new Date(),
    deletedAt: null,
    ...fields,
  });
  return business._id as Types.ObjectId;
}
const deal = (businessId: Types.ObjectId, kind: "percent" | "fixed", value: number, startsAt = at("2026-01-01")) =>
  DealModel.create({ businessId, kind, value, applies: "both", startsAt, reason: "Agreed with the owner" });
let refs = 0;
const payment = (
  businessId: Types.ObjectId,
  plan: PlanView,
  periodStart: string,
  periodEnd: string,
  fields: Partial<{ status: string; amountKobo: number; vatKobo: number; interval: string; createdAt: Date }> = {},
) =>
  BillingPaymentModel.collection.insertOne({
    businessId,
    reference: `ref_${++refs}`,
    kind: "subscription",
    status: "success",
    planId: new Types.ObjectId(plan.id),
    interval: "monthly",
    farms: 1,
    vatKobo: 0,
    createdAt: new Date(),
    deletedAt: null,
    periodStart: at(periodStart),
    periodEnd: at(periodEnd),
    paidAt: fields.status === "failed" ? null : at(periodStart),
    amountKobo: plan.monthlyKobo,
    ...fields,
  });

describe("the dashboard's monthly revenue (plan step 7.1)", () => {
  it("equals the sum of active subscriptions' monthly amounts after deals", async () => {
    const { starter, growth } = await plans();
    const settings = { vatOn: false, vatRate: 0 };
    const monthly = (
      plan: PlanView,
      interval: "monthly" | "yearly",
      farms: number,
      d: Parameters<typeof priceOf>[0]["deal"],
    ) => monthlyKobo(priceOf({ plan, interval, farms, deal: d, settings }).afterDeal, interval);

    // Counted: active, past due and grace, not paused; after each one's deal; yearly ÷ 12.
    await subscribed("Harbour Birds", starter);
    const yearly = await subscribed("Sunrise Poultry", growth, { interval: "yearly", farmsPaidFor: 3 });
    await deal(yearly, "percent", 20);
    const late = await subscribed("Late Payers", starter, { status: "past_due", pastDueSince: at("2026-12-01") });
    await deal(late, "fixed", 1_000_000);
    await subscribed("Grace Farm", growth, { status: "grace" });
    await deal(await subscribed("Old Friends", growth), "percent", 100);
    // Not counted: paused, trialing, read-only, cancelled, or a deal that has ended.
    await subscribed("Resting", growth, { pausedAt: at("2026-12-01") });
    await subscribed("Trying", growth, { status: "trialing", trialEndsAt: at("2099-01-01") });
    await subscribed("Locked", starter, { status: "read_only" });
    await subscribed("Gone", starter, { status: "cancelled", cancelledAt: at("2026-11-01") });
    const ended = await subscribed("Ended Deal", starter);
    await DealModel.create({
      businessId: ended,
      kind: "percent",
      value: 50,
      startsAt: at("2026-01-01"),
      endsAt: at("2026-06-01"),
      reason: "A launch offer for six months",
    });

    const expected =
      monthly(starter, "monthly", 1, null) +
      monthly(growth, "yearly", 3, { kind: "percent", value: 20, applies: "both" }) +
      monthly(starter, "monthly", 1, { kind: "fixed", value: 1_000_000, applies: "both" }) +
      monthly(growth, "monthly", 1, null) +
      0 +
      monthly(starter, "monthly", 1, null);
    // ₦25,000 + Growth yearly for 3 farms (₦650,000) × 80% ÷ 12 + ₦10,000 + ₦50,000 + ₦0 + ₦25,000.
    expect(expected).toBe(2_500_000 + 4_333_333 + 1_000_000 + 5_000_000 + 2_500_000);

    // Lagos's day, as the dashboard's: from 23:00 UTC it's already tomorrow there.
    const today = lagosToday();
    const { metrics, byPlan } = await companyMetrics(periodRange("last-30", today));
    expect(metrics.mrr.value).toBe(expected);
    // The same figure as the Subscriptions list.
    expect(metrics.mrr.value).toBe((await listSubscriptions()).mrrKobo);
    expect(metrics.arr.value).toBe(expected * 12);
    // Paying: counted at more than ₦0 (Old Friends' 100% deal isn't paying).
    expect(metrics.paying.value).toBe(5);
    expect(metrics.trials.value).toBe(1);
    expect(byPlan).toEqual([
      { plan: "Growth", mrrKobo: 4_333_333 + 5_000_000, businesses: 2 },
      { plan: "Starter", mrrKobo: 2_500_000 + 1_000_000 + 2_500_000, businesses: 3 },
    ]);
    // The trend's last point is now.
    expect(metrics.mrr.series.at(-1)!.value).toBe(expected);
  });
});

describe("the company's numbers over a period", () => {
  /**
   * Five businesses through autumn 2026, seen on 16 December (last 30 days: 17 Nov to 16 Dec,
   * against 18 Oct to 16 Nov):
   * - Acre pays Starter every month (VAT on its November and December payments);
   * - Bloom signs up on 20 Nov, trials Growth to 4 Dec, then pays;
   * - Coop paid to 10 Nov, failed to pay, and went read-only on 25 Nov (churn);
   * - Dawn signs up on 26 Nov, trials to 10 Dec, never pays;
   * - Ember pays Starter at 20% off to 12 Dec, then fails (past due since 12 Dec).
   */
  async function autumn() {
    const { starter, growth } = await plans();
    const acre = await on("2026-09-01T09:00:00Z", () => subscribed("Acre", starter));
    await payment(acre, starter, "2026-10-01T00:00:00Z", "2026-11-01T00:00:00Z");
    await payment(acre, starter, "2026-11-01T00:00:00Z", "2026-12-01T00:00:00Z", { vatKobo: 187_500 });
    await payment(acre, starter, "2026-12-01T00:00:00Z", "2027-01-01T00:00:00Z", { vatKobo: 187_500 });

    const bloom = await on("2026-11-20T09:00:00Z", () =>
      subscribed("Bloom", growth, { trialEndsAt: at("2026-12-04T09:00:00Z") }),
    );
    await payment(bloom, growth, "2026-12-04T09:00:00Z", "2027-01-04T09:00:00Z", { vatKobo: 375_000 });

    const coop = await on("2026-09-01T09:00:00Z", () =>
      subscribed("Coop", starter, { status: "read_only", statusChangedAt: at("2026-11-25T05:30:00Z") }),
    );
    await payment(coop, starter, "2026-10-10T00:00:00Z", "2026-11-10T00:00:00Z");
    await payment(coop, starter, "2026-11-10T00:00:00Z", "2026-12-10T00:00:00Z", {
      status: "failed",
      createdAt: at("2026-11-10T05:30:00Z"),
    });

    await on("2026-11-26T09:00:00Z", () =>
      subscribed("Dawn", growth, {
        status: "read_only",
        trialEndsAt: at("2026-12-10T09:00:00Z"),
        statusChangedAt: at("2026-12-10T09:00:00Z"),
      }),
    );

    const ember = await on("2026-09-01T09:00:00Z", () =>
      subscribed("Ember", starter, { status: "past_due", pastDueSince: at("2026-12-12T05:30:00Z") }),
    );
    await deal(ember, "percent", 20, at("2026-10-01T00:00:00Z"));
    await payment(ember, starter, "2026-10-12T00:00:00Z", "2026-11-12T00:00:00Z");
    await payment(ember, starter, "2026-11-12T00:00:00Z", "2026-12-12T00:00:00Z");
    await payment(ember, starter, "2026-12-12T00:00:00Z", "2027-01-12T00:00:00Z", {
      status: "failed",
      amountKobo: 2_000_000,
      createdAt: at("2026-12-12T05:30:00Z"),
    });

    // Money through wallets: a ₦100,000 payment for Acre on 20 Nov (Paystack keeps ₦1,500; Fowlex
    // charges ₦500), then Acre's ₦25,000 subscription income on 14 Dec, Fowlex's alone.
    await on("2026-11-20T12:00:00Z", async () => {
      const leg = { currency: "NGN", direction: "credit" as const, category: "payment" as const };
      await credit(await platformWallet(NG), { ...leg, amount: 10_000_000, charge: 150_000 }, { reference: "pay_1" });
      await credit(await businessWallet(acre), { ...leg, amount: 10_000_000, charge: 200_000 }, { reference: "pay_1" });
    });
    await on("2026-12-14T12:00:00Z", async () =>
      credit(
        await platformWallet(NG),
        { currency: "NGN", amount: 2_500_000, category: "subscription" },
        { reference: "sub_acre_dec" },
      ),
    );
  }

  const NOW = "2026-12-16T10:00:00Z";
  const point = (series: { to: string; value: number }[], day: string) => series.find((p) => p.to === day)?.value;

  it("reads how things stood at each day's end, and now live", async () => {
    await autumn();
    const data = await on(NOW, () => companyMetrics(periodRange("last-30", "2026-12-16"), at(NOW)));
    const { mrr, arr, paying, trials } = data.metrics;
    expect(data.step).toBe("day");
    expect(mrr.series).toHaveLength(30);

    // Now: Acre ₦25,000 + Bloom ₦50,000 + Ember (past due) ₦20,000.
    expect(mrr.value).toBe(9_500_000);
    expect(arr.value).toBe(9_500_000 * 12);
    expect(paying.value).toBe(3);
    // At the end of 16 Nov: Acre and Ember (Coop's period had ended on 10 Nov).
    expect(mrr.previous).toBe(4_500_000);
    expect(paying.previous).toBe(2);
    // Bloom from the day it paid; Ember still counted after its period ended, while it's chased.
    expect(point(mrr.series, "2026-12-03")).toBe(4_500_000);
    expect(point(mrr.series, "2026-12-04")).toBe(9_500_000);
    expect(point(mrr.series, "2026-12-13")).toBe(9_500_000);

    // Trials: Bloom from 20 Nov, Dawn from 26 Nov; none now.
    expect(point(trials.series, "2026-11-25")).toBe(1);
    expect(point(trials.series, "2026-11-30")).toBe(2);
    expect(point(trials.series, "2026-12-05")).toBe(1);
    expect(trials.value).toBe(0);
  });

  it("counts what happened in the period against the period before", async () => {
    await autumn();
    const { metrics, attention } = await on(NOW, () => companyMetrics(periodRange("last-30", "2026-12-16"), at(NOW)));
    // Bloom and Dawn's trials ended; Bloom paid.
    expect(metrics.trialToPaid).toMatchObject({ value: 50, detail: { ended: 2, converted: 1 } });
    expect(point(metrics.trialToPaid.series, "2026-12-04")).toBe(100);
    expect(point(metrics.trialToPaid.series, "2026-12-10")).toBe(0);
    // Coop stopped after paying; 1 of the 2 paying at the start.
    expect(metrics.churn).toMatchObject({ value: 1, previous: 0, detail: { rate: 50, payingAtStart: 2 } });
    // Ember's charge failed on 12 Dec; Coop's on 10 Nov, in the period before.
    expect(metrics.failedPayments).toMatchObject({ value: 1, previous: 1, detail: { amountKobo: 2_000_000 } });
    expect(metrics.signUps).toMatchObject({ value: 2, previous: 0 });
    expect(point(metrics.signUps.series, "2026-11-20")).toBe(1);
    // VAT on Acre's December and Bloom's first payment; Acre's November one before.
    expect(metrics.vat).toMatchObject({ value: 187_500 + 375_000, previous: 187_500 });
    expect(attention).toEqual({ pastDue: 1, trialsEnding: 0 });
  });

  it("follows the wallets: held for businesses, Fowlex's own money and its charges", async () => {
    await autumn();
    const { metrics } = await on(NOW, () => companyMetrics(periodRange("last-30", "2026-12-16"), at(NOW)));
    // Acre's wallet holds ₦98,000; the platform ₦98,500 + ₦25,000; ours ₦500 + ₦25,000.
    expect(metrics.held).toMatchObject({ value: 9_800_000, previous: 0 });
    expect(point(metrics.held.series, "2026-11-19")).toBe(0);
    expect(point(metrics.held.series, "2026-11-20")).toBe(9_800_000);
    expect(metrics.ours).toMatchObject({ value: 2_550_000, previous: 0, detail: { platform: 12_350_000 } });
    expect(point(metrics.ours.series, "2026-12-13")).toBe(50_000);
    // Only the payment's charge is a charge: subscription income isn't.
    expect(metrics.charges).toMatchObject({ value: 50_000, previous: 0 });
    expect(point(metrics.charges.series, "2026-11-20")).toBe(50_000);
  });

  it("goes month by month over a longer period, the last month to now", async () => {
    await autumn();
    const data = await on(NOW, () => companyMetrics(periodRange("6m", "2026-12-16"), at(NOW)));
    expect(data.step).toBe("month");
    expect(data.metrics.mrr.series.map((p) => [p.from, p.to])).toEqual([
      ["2026-07-01", "2026-07-31"],
      ["2026-08-01", "2026-08-31"],
      ["2026-09-01", "2026-09-30"],
      ["2026-10-01", "2026-10-31"],
      ["2026-11-01", "2026-11-30"],
      ["2026-12-01", "2026-12-16"],
    ]);
    // End of October: Acre, Coop and Ember; end of November: Acre and Ember (Bloom on trial).
    expect(data.metrics.mrr.series.map((p) => p.value)).toEqual([0, 0, 0, 7_000_000, 4_500_000, 9_500_000]);
    expect(data.metrics.signUps.series.map((p) => p.value)).toEqual([0, 0, 3, 0, 2, 0]);
  });

  it("shows a past period as it stood at its end, not now", async () => {
    await autumn();
    const data = await on(NOW, () => companyMetrics(periodRange("last-month", "2026-12-16"), at(NOW)));
    expect(data.to).toBe("2026-11-30");
    expect(data.metrics.mrr.value).toBe(4_500_000);
    expect(data.metrics.trials.value).toBe(2);
    expect(data.byPlan).toEqual([{ plan: "Starter", mrrKobo: 4_500_000, businesses: 2 }]);
  });

  it("prefers the day's snapshot where the daily job took one, and rebuilds the rest", async () => {
    await autumn();
    const snapshot = (day: string, mrrKobo: number, heldKobo: number) =>
      MetricSnapshotModel.create({
        day,
        mode: "test",
        mrrKobo,
        paying: 7,
        trials: 4,
        heldKobo,
        platformKobo: heldKobo + 1_000,
        oursKobo: 1_000,
        takenAt: at(`${day}T05:30:00Z`),
      });
    await snapshot("2026-11-25", 1_234_500, 5_000_000);
    await snapshot("2026-11-30", 2_000_000, 6_000_000);
    // A live snapshot doesn't count in test money.
    await MetricSnapshotModel.create({
      day: "2026-11-26",
      mode: "live",
      mrrKobo: 99,
      paying: 1,
      trials: 0,
      heldKobo: 0,
      platformKobo: 0,
      oursKobo: 0,
      takenAt: at("2026-11-26T05:30:00Z"),
    });
    const last30 = await on(NOW, () => companyMetrics(periodRange("last-30", "2026-12-16"), at(NOW)));
    expect(point(last30.metrics.mrr.series, "2026-11-25")).toBe(1_234_500);
    expect(point(last30.metrics.paying.series, "2026-11-25")).toBe(7);
    expect(point(last30.metrics.trials.series, "2026-11-25")).toBe(4);
    expect(point(last30.metrics.held.series, "2026-11-25")).toBe(5_000_000);
    expect(point(last30.metrics.ours.series, "2026-11-25")).toBe(1_000);
    // The days around it are rebuilt from the records.
    expect(point(last30.metrics.mrr.series, "2026-11-24")).toBe(4_500_000);
    expect(point(last30.metrics.mrr.series, "2026-11-26")).toBe(4_500_000);

    // A period ending on a snapshotted day: its totals from the snapshot, its plans from the records.
    const november = await on(NOW, () => companyMetrics(periodRange("last-month", "2026-12-16"), at(NOW)));
    expect(november.metrics.mrr.value).toBe(2_000_000);
    expect(november.metrics.ours.detail).toEqual({ platform: 6_001_000 });
    expect(november.byPlan).toEqual([{ plan: "Starter", mrrKobo: 4_500_000, businesses: 2 }]);
  });

  it("never counts a trial that ended or was cancelled without paying as churn", async () => {
    const { starter } = await plans();
    // Never paid: a trial cancelled, and a trial that lapsed to read-only.
    await on("2026-11-01T09:00:00Z", () =>
      subscribed("Tried", starter, {
        status: "cancelled",
        trialEndsAt: at("2026-11-15T09:00:00Z"),
        cancelledAt: at("2026-11-20T09:00:00Z"),
      }),
    );
    await on("2026-11-01T09:00:00Z", () =>
      subscribed("Lapsed", starter, {
        status: "read_only",
        trialEndsAt: at("2026-11-21T09:00:00Z"),
        statusChangedAt: at("2026-11-21T09:00:00Z"),
      }),
    );
    // Paid, then cancelled: churn.
    const paid = await on("2026-10-01T09:00:00Z", () =>
      subscribed("Paid", starter, { status: "cancelled", cancelledAt: at("2026-11-28T09:00:00Z") }),
    );
    await payment(paid, starter, "2026-10-28T00:00:00Z", "2026-11-28T00:00:00Z");
    const { metrics } = await on(NOW, () => companyMetrics(periodRange("last-30", "2026-12-16"), at(NOW)));
    expect(metrics.churn.value).toBe(1);
    expect(metrics.trialToPaid.detail).toMatchObject({ ended: 1, converted: 0 });
  });

  it("reads the records it's given, whatever their gaps", async () => {
    const { starter, growth } = await plans();
    const old = (name: string, plan: PlanView, fields: SubFields & { planId?: Types.ObjectId } = {}) =>
      on("2026-09-01T09:00:00Z", () => subscribed(name, plan, fields));
    // Paid at checkout (no period start), open-ended, with no plan of its own: the subscription's.
    const open = await old("Open", starter);
    await payment(open, starter, "2026-11-01T08:00:00Z", "2026-11-01T08:00:00Z", {
      periodStart: null,
      periodEnd: null,
      planId: null,
    } as never);
    const twin = await old("Twin", starter);
    await payment(twin, starter, "2026-11-01T08:00:00Z", "2026-12-01T08:00:00Z");
    // Neither a period start nor a payment day: counted from when it was made.
    const bare = await old("Bare", growth);
    await payment(bare, growth, "2026-11-02T08:00:00Z", "2026-11-10T00:00:00Z", {
      periodStart: null,
      paidAt: null,
      createdAt: at("2026-11-02T08:00:00Z"),
    } as never);
    const quit = await old("Quit", starter, { status: "cancelled", cancelledAt: at("2026-11-03T08:00:00Z") });
    await payment(quit, starter, "2026-10-15T00:00:00Z", "2026-11-15T00:00:00Z");
    const rest = await old("Rest", growth, { pausedAt: at("2026-11-08T08:00:00Z") });
    await payment(rest, growth, "2026-11-01T08:00:00Z", "2026-12-01T08:00:00Z");
    const ghost = await old("Ghost", growth, { planId: new Types.ObjectId() });
    await payment(ghost, growth, "2026-11-01T08:00:00Z", "2026-12-01T08:00:00Z", {
      planId: new Types.ObjectId(),
    } as never);
    await old("Owed", growth, { status: "grace", pastDueSince: at("2026-11-20T05:30:00Z"), farmsPaidFor: undefined });
    await old("Tried", growth, {
      status: "cancelled",
      trialEndsAt: at("2026-11-25T09:00:00Z"),
      cancelledAt: at("2026-11-10T09:00:00Z"),
    });

    const data = await on(NOW, () => companyMetrics(customRange("2026-11-01", "2026-11-30", "2026-12-16"), at(NOW)));
    const mrr = data.metrics.mrr.series;
    expect(point(mrr, "2026-11-01")).toBe(12_500_000); // Open, Twin, Quit, Rest
    expect(point(mrr, "2026-11-02")).toBe(17_500_000); // and Bare
    expect(point(mrr, "2026-11-05")).toBe(15_000_000); // Quit cancelled
    expect(point(mrr, "2026-11-09")).toBe(10_000_000); // Rest paused
    expect(point(mrr, "2026-11-10")).toBe(5_000_000); // Bare's period over
    expect(point(mrr, "2026-11-20")).toBe(10_000_000); // Owed chased, for one farm
    expect(point(data.metrics.trials.series, "2026-11-09")).toBe(1);
    expect(point(data.metrics.trials.series, "2026-11-11")).toBe(0);
    // Two plans bringing in the same: by name.
    expect(data.byPlan).toEqual([
      { plan: "Growth", mrrKobo: 5_000_000, businesses: 1 },
      { plan: "Starter", mrrKobo: 5_000_000, businesses: 2 },
    ]);
  });

  it("is calm with nothing yet", async () => {
    const data = await companyMetrics(periodRange("month", lagosToday()));
    expect(data.metrics.mrr.value).toBe(0);
    expect(data.metrics.churn.detail).toEqual({ rate: 0, payingAtStart: 0 });
    expect(data.metrics.trialToPaid.value).toBe(0);
    expect(data.byPlan).toEqual([]);
  });
});

describe("who sees Fowlex's revenue and money", () => {
  it("is billing and treasury, and the super admin; never support or sales, checked on the server", async () => {
    expect(seesMoney("super_admin")).toBe(true);
    expect(seesMoney("billing")).toBe(true);
    expect(seesMoney("treasury")).toBe(true);
    expect(seesMoney("read_only")).toBe(true);
    expect(seesMoney("support")).toBe(false);
    expect(seesMoney("sales")).toBe(false);

    const { starter } = await plans();
    await subscribed("Harbour Birds", starter);
    const data = await companyMetrics(periodRange("last-30", lagosToday()));
    const support = metricsFor("support", data);
    // Support never receives a revenue figure: not in the numbers, not by plan.
    expect(support.money).toBe(false);
    for (const key of MONEY_METRICS) expect(support.metrics[key]).toBeUndefined();
    expect(support.byPlan).toEqual([]);
    expect(JSON.stringify(support)).not.toContain("2500000");
    expect(Object.keys(support.metrics).sort()).toEqual(["churn", "signUps", "trialToPaid", "trials"]);
    expect(support.attention).toEqual(data.attention);

    const billing = metricsFor("billing", data);
    expect(billing.money).toBe(true);
    expect(billing.metrics.mrr?.value).toBe(2_500_000);
    expect(billing.byPlan).toHaveLength(1);
    // Each opens on a number it may see.
    expect(defaultMetricOf(billing)).toBe("mrr");
    expect(defaultMetricOf(support)).toBe("signUps");
  });
});

describe("the daily snapshot", () => {
  it("keeps how Fowlex stands today, once per Lagos day and mode, replaced when run again", async () => {
    const { starter } = await plans();
    await subscribed("Harbour Birds", starter);
    const first = await takeMetricSnapshot(at("2026-12-16T05:30:00Z"));
    expect(first).toMatchObject({ day: "2026-12-16", mode: "test", mrrKobo: 2_500_000, paying: 1, trials: 0 });
    await subscribed("Sunrise Poultry", starter);
    await takeMetricSnapshot(at("2026-12-16T22:00:00Z"));
    const rows = await MetricSnapshotModel.find({}).lean();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ day: "2026-12-16", mrrKobo: 5_000_000, paying: 2, heldKobo: 0, oursKobo: 0 });
    await takeMetricSnapshot(at("2026-12-16T23:30:00Z"));
    expect((await MetricSnapshotModel.find({}).lean()).map((r) => r.day).sort()).toEqual(["2026-12-16", "2026-12-17"]);
  });
});

describe("the dashboard's building blocks", () => {
  it("knows its numbers by name, from the address", () => {
    expect(isMetricKey("churn")).toBe(true);
    expect(isMetricKey("mrr")).toBe(true);
    expect(isMetricKey("toString")).toBe(false);
    expect(isMetricKey(undefined)).toBe(false);
  });

  it("knows a Lagos day's first and last moment", () => {
    expect(startOfDay("2026-12-16").toISOString()).toBe("2026-12-15T23:00:00.000Z");
    expect(endOfDay("2026-12-16").toISOString()).toBe("2026-12-16T22:59:59.999Z");
  });

  it("draws two months or less by day, longer by month", () => {
    const days = bucketsOf({ from: "2026-11-01", to: "2026-12-31", months: ["2026-11", "2026-12"] });
    expect(days.step).toBe("day");
    expect(days.buckets).toHaveLength(61);
    const months = bucketsOf({ from: "2026-10-15", to: "2026-12-31", months: ["2026-10", "2026-11", "2026-12"] });
    expect(months).toEqual({
      step: "month",
      buckets: [
        { from: "2026-10-15", to: "2026-10-31" },
        { from: "2026-11-01", to: "2026-11-30" },
        { from: "2026-12-01", to: "2026-12-31" },
      ],
    });
  });

  it("finds the deal in force at a moment, as dealAt does", () => {
    const id = new Types.ObjectId();
    const deals = [
      {
        businessId: id,
        kind: "percent" as const,
        value: 10,
        applies: "both" as const,
        startsAt: at("2026-01-01"),
        endsAt: null,
        endedAt: null,
      },
      {
        businessId: id,
        kind: "fixed" as const,
        value: 5,
        applies: "monthly" as const,
        startsAt: at("2026-06-01"),
        endsAt: at("2026-07-01"),
        endedAt: null,
      },
      {
        businessId: id,
        kind: "percent" as const,
        value: 50,
        applies: "both" as const,
        startsAt: at("2026-08-01"),
        endsAt: null,
        endedAt: at("2026-08-15"),
      },
    ];
    expect(dealIn(deals, at("2026-03-01"))).toEqual({ kind: "percent", value: 10, applies: "both" });
    expect(dealIn(deals, at("2026-06-15"))).toEqual({ kind: "fixed", value: 5, applies: "monthly" });
    expect(dealIn(deals, at("2026-08-10"))?.value).toBe(50);
    expect(dealIn(deals, at("2026-08-20"))?.value).toBe(10);
    expect(dealIn(undefined, at("2026-08-20"))).toBeNull();
    expect(dealIn(deals, at("2025-01-01"))).toBeNull();
  });
});
