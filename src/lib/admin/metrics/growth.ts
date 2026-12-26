import "server-only";

import { type PeriodRange, shiftDay } from "@/lib/analytics/period";
import { today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { asPlatform } from "@/lib/tenancy/context";
import { walletMode } from "@/lib/wallets/mode";
import { position } from "@/lib/wallets/platform";
import { PAYSTACK_REGION } from "@/lib/wallets/treasury";
import { BusinessModel } from "@/models/business";
import { type MetricSnapshot, MetricSnapshotModel } from "@/models/metric-snapshot";

import {
  type CompanyMetrics,
  DAY_MS,
  type Metric,
  type MetricKey,
  TRIAL_SOON_DAYS,
  bucketsOf,
  endOfDay,
  startOfDay,
} from "./keys";
import { chargesIn, walletDays, walletsAt } from "./money";
import { type Standing, churnedIn, failedIn, readBook, standingAt, standingNow, trialsEnded, vatIn } from "./revenue";

/**
 * The company's numbers for the console's dashboard (plan step 7.1), each worked out from the real
 * records for a period, with the period before for its change and a series for its trend. Days and
 * months are Lagos's.
 *
 * Two kinds of number:
 * - **At a moment** (how things stand): monthly recurring revenue, the yearly run rate, paying
 *   businesses, trials, money held for businesses, Fowlex's own money. The period's figure is at
 *   its end; the change is against the end of the period before; each point of the trend is at the
 *   end of its day or month. Now (a period that ends today) is read live.
 * - **Over a period** (what happened): trial-to-paid, churn, failed payments, new sign-ups, VAT
 *   collected, Fowlex's charges earned. The figure is the period's total; the change is against
 *   the period before's; each point is its day's or month's.
 *
 * Definitions (written on the dashboard too), after Stripe Billing's:
 * - **Monthly recurring revenue (MRR):** what every subscription that's paying, or being chased to
 *   pay (active, past due, in grace), and isn't paused, brings in a month: its price after its
 *   deal, before VAT (priceOf), a yearly price spread over twelve. Now, it's exactly the
 *   Subscriptions list's monthly revenue (listSubscriptions). Before now, a subscription counts
 *   from what it paid for then: the plan, interval and farms of the period paid for that covers the
 *   moment (or, for one being chased now, since it fell due), priced with its deal at that moment.
 * - **Yearly run rate:** MRR × 12.
 * - **Paying businesses:** subscriptions counted in MRR with more than ₦0 a month (a 100% deal
 *   isn't paying).
 * - **Trials:** trialing now; before now, those whose trial had begun and not yet ended.
 * - **Trial to paid:** of the trials that ended in the period, the share that paid Fowlex (a
 *   successful subscription payment of more than ₦0, by now).
 * - **Churn:** businesses that had paid and stopped in the period: cancelled, or read-only after
 *   their payments failed. A trial that ends or is cancelled without ever paying isn't churn (trial
 *   to paid counts it). Its rate is against the paying businesses at the period's start.
 * - **Failed payments:** subscription charges that didn't go through in the period.
 * - **New sign-ups:** businesses made in the period.
 * - **VAT collected:** the VAT on successful subscription payments in the period (refunded ones
 *   left out).
 * - **Money held for businesses:** every business wallet together (in this server's mode): money
 *   Fowlex owes businesses.
 * - **Fowlex's own money (profit or loss):** the platform wallet (Fowlex's Paystack balance) less
 *   what's held for businesses (src/lib/wallets/platform.ts). Negative is a loss, shown as it is.
 * - **History:** a day the daily billing job snapshotted (MetricSnapshot) reads from its snapshot;
 *   any other day before now is rebuilt from the records, as above.
 * - **Fowlex's charges earned:** on money that moved through wallets (payments in, deposits, payouts,
 *   withdrawals), what the platform wallet kept beyond what businesses got: Fowlex's charge, net of
 *   any difference in Paystack's fee.
 */

// ---------------------------------------------------------------------------------------------

/**
 * The dashboard's numbers for `period` (src/lib/analytics/period.ts), as of `now`. See the top of
 * this file for what each one is.
 */
export async function companyMetrics(period: PeriodRange, now: Date = new Date()): Promise<CompanyMetrics> {
  await connectDb();
  return asPlatform(async () => {
    const mode = walletMode();
    const today = lagosToday(now);
    const [book, live, days, wallets, snapshots] = await Promise.all([
      readBook(),
      standingNow(),
      walletDays(mode),
      position(PAYSTACK_REGION, mode),
      MetricSnapshotModel.find({ mode, day: { $gte: shiftDay(period.previous.from, -1), $lte: period.to } }).lean<
        MetricSnapshot[]
      >(),
    ]);
    const { step, buckets } = bucketsOf(period);
    const snap = new Map(snapshots.map((s) => [s.day, s]));

    // A moment's standing: live for today (or later), the day's snapshot, or rebuilt from the records.
    const standing = (day: string): Standing => {
      if (day >= today) return live;
      const s = snap.get(day);
      return s ? { mrr: s.mrrKobo, paying: s.paying, trials: s.trials, byPlan: null } : standingAt(book, endOfDay(day));
    };
    const money = (day: string) => {
      if (day >= today) return { platform: wallets.platform, held: wallets.held, ours: wallets.ours };
      const s = snap.get(day);
      return s ? { platform: s.platformKobo, held: s.heldKobo, ours: s.oursKobo } : walletsAt(days, day);
    };

    const atEnd = standing(period.to);
    const atPrevEnd = standing(period.previous.to);
    const moneyEnd = money(period.to);
    const moneyPrev = money(period.previous.to);
    const pointStanding = buckets.map((b) => ({ ...b, s: standing(b.to), m: money(b.to) }));

    const atMoment = (key: MetricKey, pick: (s: Standing) => number): Metric => ({
      key,
      value: pick(atEnd),
      previous: pick(atPrevEnd),
      series: pointStanding.map(({ from, to, s }) => ({ from, to, value: pick(s) })),
    });
    const inMoney = (
      key: MetricKey,
      pick: (m: { held: number; ours: number; platform: number }) => number,
    ): Metric => ({
      key,
      value: pick(moneyEnd),
      previous: pick(moneyPrev),
      series: pointStanding.map(({ from, to, m }) => ({ from, to, value: pick(m) })),
    });
    const span = (b: { from: string; to: string }) => [startOfDay(b.from), endOfDay(b.to)] as const;
    const overPeriod = (
      key: MetricKey,
      of: (from: Date, to: Date, r: { from: string; to: string }) => number,
    ): Metric => ({
      key,
      value: of(...span(period), period),
      previous: of(...span(period.previous), period.previous),
      series: buckets.map((b) => ({ ...b, value: of(...span(b), b) })),
    });

    const trialsNow = trialsEnded(book, ...span(period), now);
    const trialsBefore = trialsEnded(book, ...span(period.previous), now);
    const churn = overPeriod("churn", (f, t) => churnedIn(book, f, t));
    const payingAtStart = standing(shiftDay(period.from, -1)).paying;
    const failed = overPeriod("failedPayments", (f, t) => failedIn(book, f, t).count);
    const signUps = await signUpsSince(period.previous.from);

    const soon = new Date(now.getTime() + TRIAL_SOON_DAYS * DAY_MS);
    const metrics: Record<MetricKey, Metric> = {
      mrr: atMoment("mrr", (s) => s.mrr),
      arr: atMoment("arr", (s) => s.mrr * 12),
      paying: atMoment("paying", (s) => s.paying),
      trials: atMoment("trials", (s) => s.trials),
      held: inMoney("held", (m) => m.held),
      ours: { ...inMoney("ours", (m) => m.ours), detail: { platform: moneyEnd.platform } },
      trialToPaid: {
        ...overPeriod("trialToPaid", (f, t) => trialsEnded(book, f, t, now).rate),
        detail: { ended: trialsNow.ended, converted: trialsNow.converted, previousEnded: trialsBefore.ended },
      },
      churn: {
        ...churn,
        detail: { rate: payingAtStart ? Math.round((churn.value / payingAtStart) * 1000) / 10 : 0, payingAtStart },
      },
      failedPayments: { ...failed, detail: { amountKobo: failedIn(book, ...span(period)).amountKobo } },
      signUps: overPeriod("signUps", (_f, _t, r) => signUps(r)),
      vat: overPeriod("vat", (f, t) => vatIn(book, f, t)),
      charges: overPeriod("charges", (_f, _t, r) => chargesIn(days, r.from, r.to)),
    };

    return {
      from: period.from,
      to: period.to,
      previous: { from: period.previous.from, to: period.previous.to },
      step,
      metrics,
      // A snapshot keeps the totals only: the plans are worked out from the records.
      byPlan: atEnd.byPlan ?? standingAt(book, endOfDay(period.to)).byPlan!,
      attention: {
        pastDue: live.pastDue,
        trialsEnding: book.subs.filter(
          (s) => s.status === "trialing" && !!s.trialEndsAt && s.trialEndsAt > now && s.trialEndsAt <= soon,
        ).length,
      },
      mode,
      asOf: now.toISOString(),
    };
  });
}

/** New businesses by Lagos day since `earliest`, read once; counts any range of days from them. */
async function signUpsSince(earliest: string) {
  const rows = await BusinessModel.aggregate<{ _id: string; n: number }>([
    { $match: { createdAt: { $gte: startOfDay(earliest) } } },
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Africa/Lagos" } },
        n: { $sum: 1 },
      },
    },
  ]);
  return (r: { from: string; to: string }) =>
    rows.filter((d) => d._id >= r.from && d._id <= r.to).reduce((s, d) => s + d.n, 0);
}
