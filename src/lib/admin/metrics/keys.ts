import "server-only";

import { monthIn, shiftDay } from "@/lib/analytics/period";
import { type AdminRole, canAdmin } from "@/lib/admin/permissions";

export const AT_MOMENT = ["mrr", "arr", "paying", "trials", "held", "ours"] as const;
export const OVER_PERIOD = ["trialToPaid", "churn", "failedPayments", "signUps", "vat", "charges"] as const;
export type MetricKey = (typeof AT_MOMENT)[number] | (typeof OVER_PERIOD)[number];

/** Whether an address names one of the dashboard's numbers (`?metric=`). */
export const isMetricKey = (raw: unknown): raw is MetricKey =>
  (AT_MOMENT as readonly unknown[]).includes(raw) || (OVER_PERIOD as readonly unknown[]).includes(raw);

/** The numbers about Fowlex's revenue and money: only for roles that read billing or treasury. */
export const MONEY_METRICS: MetricKey[] = ["mrr", "arr", "paying", "vat", "failedPayments", "held", "ours", "charges"];

/**
 * Whether a staff role may see Fowlex's revenue and money on the dashboard: those that read
 * payments or change subscriptions (billing), or mind wallets and treasury.
 */
export const seesMoney = (role: AdminRole) =>
  (["payments.read", "subscription.change", "wallet.correct", "treasury.withdraw"] as const).some((a) =>
    canAdmin(role, a),
  );

/**
 * The dashboard's numbers as `role` may see them: without revenue and money (the figures, and
 * revenue by plan) for a role that doesn't read billing or treasury. Done on the server, so those
 * figures never reach that browser.
 */
export function metricsFor(role: AdminRole, data: CompanyMetrics): VisibleMetrics {
  if (seesMoney(role)) return { ...data, money: true };
  const metrics: Partial<Record<MetricKey, Metric>> = {};
  for (const [key, m] of Object.entries(data.metrics) as [MetricKey, Metric][])
    if (!MONEY_METRICS.includes(key)) metrics[key] = m;
  return { ...data, metrics, byPlan: [], money: false };
}

export type VisibleMetrics = Omit<CompanyMetrics, "metrics"> & {
  metrics: Partial<Record<MetricKey, Metric>>;
  /** Whether revenue and money are in it. */
  money: boolean;
};

/** A point on a trend: its days, a label, and the figure. */
export type Point = { from: string; to: string; value: number };

export type Metric = {
  key: MetricKey;
  value: number;
  previous: number;
  series: Point[];
  /** More to say about it: a rate, an amount, a count. */
  detail?: Record<string, number>;
};

export type PlanShare = { plan: string; mrrKobo: number; businesses: number };

export type CompanyMetrics = {
  from: string;
  to: string;
  previous: { from: string; to: string };
  /** Points by day for a period of two months or less; by month beyond. */
  step: "day" | "month";
  metrics: Record<MetricKey, Metric>;
  /** MRR by plan, at the period's end (now, when it ends today), biggest first. */
  byPlan: PlanShare[];
  /** What waits on someone now. */
  /** Past due (isPastDue: in retries or grace), and trials ending this week. */
  attention: { pastDue: number; trialsEnding: number };
  mode: "test" | "live";
  asOf: string;
};

/** A period this long or shorter is drawn day by day. */
export const DAILY_MAX_DAYS = 62;
/** Trials ending within this many days are flagged. */
export const TRIAL_SOON_DAYS = 7;

export const DAY_MS = 86_400_000;
/** The last moment of a Lagos day (Lagos keeps UTC+1 all year). */
export const endOfDay = (day: string) => new Date(Date.parse(`${day}T23:59:59.999+01:00`));
/** The first moment of a Lagos day. */
export const startOfDay = (day: string) => new Date(Date.parse(`${day}T00:00:00+01:00`));
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;

/** The buckets a range is drawn in: each day, or each month (its days in the range). */
export function bucketsOf(range: { from: string; to: string; months: string[] }): {
  step: "day" | "month";
  buckets: { from: string; to: string }[];
} {
  if (daysBetween(range.from, range.to) <= DAILY_MAX_DAYS) {
    const buckets: { from: string; to: string }[] = [];
    for (let d = range.from; d <= range.to; d = shiftDay(d, 1)) buckets.push({ from: d, to: d });
    return { step: "day", buckets };
  }
  return { step: "month", buckets: range.months.map((m) => monthIn(range, m)) };
}
