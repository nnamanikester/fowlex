"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  BadgePercent,
  CalendarClock,
  ChartNoAxesCombined,
  CircleAlert,
  Coins,
  Hourglass,
  Landmark,
  type LucideIcon,
  Receipt,
  Repeat,
  Sprout,
  TrendingUp,
  UserMinus,
  Users,
  Vault,
} from "lucide-react";

import { useConsole } from "../../_components/console-context";
import { BreakdownBar, TrendChart } from "@/components/charts";
import { MetricCard, Panel } from "@/components/kit";
import { Stagger } from "@/components/onboarding/motion";
import { defaultMetricOf, type Metric, type MetricKey, type VisibleMetrics } from "@/lib/admin/dashboard-keys";
import { formatNaira } from "@/lib/money";
import { counted } from "@/lib/words";

type Kind = "money" | "count" | "percent";

/** Each number on the dashboard: its name, how it reads, which way is good, and what it means. */
export const DASHBOARD_METRICS: Record<
  MetricKey,
  { label: string; icon: LucideIcon; kind: Kind; invert?: boolean; about: string }
> = {
  mrr: {
    label: "Monthly revenue",
    icon: Repeat,
    kind: "money",
    about:
      "What paying subscriptions bring in a month: active, past due and in grace, not paused; after deals, before VAT; yearly ÷ 12.",
  },
  arr: { label: "Yearly run rate", icon: TrendingUp, kind: "money", about: "Monthly revenue × 12." },
  paying: {
    label: "Paying businesses",
    icon: Users,
    kind: "count",
    about: "Subscriptions in monthly revenue at more than ₦0 a month. A 100% deal isn't paying.",
  },
  vat: {
    label: "VAT collected",
    icon: Receipt,
    kind: "money",
    about: "VAT on successful subscription payments in the period, refunded ones left out.",
  },
  signUps: { label: "New sign-ups", icon: Sprout, kind: "count", about: "Businesses made in the period." },
  trials: {
    label: "Trials",
    icon: Hourglass,
    kind: "count",
    about: "Businesses on a trial: now, or at the end of each day or month before.",
  },
  trialToPaid: {
    label: "Trial to paid",
    icon: BadgePercent,
    kind: "percent",
    about: "Of trials that ended in the period, the share that went on to pay Fowlex.",
  },
  churn: {
    label: "Churn",
    icon: UserMinus,
    kind: "count",
    invert: true,
    about:
      "Businesses that had paid and stopped in the period: cancelled, or read-only after failing to pay. A trial that ends or is cancelled without paying isn't churn (Trial to paid counts it). The rate is against those paying at its start.",
  },
  failedPayments: {
    label: "Failed payments",
    icon: CircleAlert,
    kind: "count",
    invert: true,
    about: "Subscription charges that didn't go through in the period.",
  },
  held: {
    label: "Held for businesses",
    icon: Vault,
    kind: "money",
    about: "Every business wallet together: money Fowlex owes businesses.",
  },
  ours: {
    label: "Fowlex's own money",
    icon: Landmark,
    kind: "money",
    about:
      "The platform wallet (Fowlex's Paystack balance) less what's held for businesses. Below ₦0 is a loss, shown as it is.",
  },
  charges: {
    label: "Charges earned",
    icon: Coins,
    kind: "money",
    about: "Fowlex's charges on money that moved through wallets in the period.",
  },
};

/** Numbers read at a moment (the period's end), rather than added up over it. */
const AT_A_MOMENT: MetricKey[] = ["mrr", "arr", "paying", "trials", "held", "ours"];

const SECTIONS: { title: string; keys: MetricKey[] }[] = [
  { title: "Revenue", keys: ["mrr", "arr", "paying", "vat"] },
  { title: "Growth", keys: ["signUps", "trials", "trialToPaid", "churn"] },
  { title: "Money", keys: ["failedPayments", "held", "ours", "charges"] },
];

/** A figure as it reads on a card (compact money) or in full (the chart's table, screen readers). */
export function formatMetric(value: number, kind: Kind, compact = false) {
  if (kind === "money") return formatNaira(value, { compact });
  if (kind === "percent") return `${value.toLocaleString("en-NG", { maximumFractionDigits: 1 })}%`;
  return value.toLocaleString("en-NG");
}

/** How a figure moved against the period before: "+12.5%", or points for a rate, or a count. */
export function changeOf(m: Pick<Metric, "value" | "previous">, kind: Kind) {
  const diff = m.value - m.previous;
  const direction = diff > 0 ? "up" : diff < 0 ? "down" : "flat";
  if (kind === "percent")
    return { direction, value: `${Math.abs(diff).toLocaleString("en-NG", { maximumFractionDigits: 1 })} pts` } as const;
  if (kind === "count" && Math.abs(m.previous) < 10) return { direction, value: `${Math.abs(diff)}` } as const;
  if (m.previous === 0) return { direction, value: diff === 0 ? "0%" : "new" } as const;
  const pct = (Math.abs(diff) / Math.abs(m.previous)) * 100;
  return { direction, value: `${pct.toLocaleString("en-NG", { maximumFractionDigits: 1 })}%` } as const;
}

const dayWords = (day: string, step: "day" | "month") =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString(
    "en-GB",
    step === "day" ? { day: "numeric", month: "short" } : { month: "short", year: "numeric" },
  );

/**
 * The console's home (plan step 7.1): what needs a look, then twelve numbers in three rows
 * (revenue, growth, money), each with its change against the period before and its trend; the
 * chosen one (`?metric=`) drawn large with its definition; monthly revenue by plan; and how each
 * number is worked out.
 */
export function Dashboard({
  data,
  metric: asked,
  query,
  comparedTo,
}: {
  /** As the signed-in role may see them (metricsFor): revenue and money only for billing and treasury. */
  data: VisibleMetrics;
  metric: MetricKey;
  /** The address's other choices (the period), kept when a card is chosen. */
  query: Record<string, string>;
  /** "vs the 30 days before" */
  comparedTo: string;
}) {
  const { can } = useConsole();
  const hrefFor = (key: MetricKey) => {
    const params = new URLSearchParams(query);
    if (key === defaultMetricOf(data)) params.delete("metric");
    else params.set("metric", key);
    const s = params.toString();
    return s ? `/?${s}` : "/";
  };
  const chosen = data.metrics[asked] ?? data.metrics[defaultMetricOf(data)]!;
  const metric = chosen.key;
  const about = DASHBOARD_METRICS[metric];
  const chartUnit = about.kind === "money" ? "kobo" : about.kind === "percent" ? "percent" : "count";
  const rows = chosen.series.map((p) => ({ label: dayWords(p.to, data.step), value: p.value }));

  const subscriptions = can("subscription.change") || can("payments.read");
  const attention = [
    // The same list on every page: past due here, in Businesses' view, and in Subscriptions' filter.
    {
      n: data.attention.pastDue,
      label: `${data.attention.pastDue} past due`,
      href: "/businesses?view=past_due",
      may: can("businesses.read"),
    },
    {
      n: data.attention.trialsEnding,
      label: `${counted(data.attention.trialsEnding, "trial")} ending this week`,
      href: "/subscriptions?view=trial_ending",
      may: subscriptions,
    },
  ].filter((a) => a.n > 0);

  return (
    <div className="space-y-8">
      {attention.length > 0 && (
        <section aria-label="Needs a look" className="flex flex-wrap items-center gap-2">
          <span className="mr-1 flex items-center gap-1.5 text-sm font-semibold text-fg-muted">
            <CalendarClock className="size-4 text-warning" aria-hidden />
            Needs a look
          </span>
          {attention.map((a) => {
            const { label } = a;
            return a.may ? (
              <Link
                key={a.href}
                href={a.href}
                className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-full border border-warning-line bg-warning-subtle px-3 text-sm font-semibold text-warning-fg transition-colors hover:border-warning"
              >
                {label}
                <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            ) : (
              <span
                key={a.href}
                className="inline-flex h-8 items-center rounded-full bg-warning-subtle px-3 text-sm font-semibold text-warning-fg"
              >
                {label}
              </span>
            );
          })}
        </section>
      )}

      {SECTIONS.map((section, si) => {
        // Only the numbers this role may see; a section with none is left out.
        const keys = section.keys.filter((k) => data.metrics[k]);
        if (!keys.length) return null;
        return (
          <section key={section.title} aria-label={section.title} className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-fg-subtle">{section.title}</h2>
            <Stagger from={si * 4} className="grid grid-cols-2 gap-3 sm:gap-4 min-[1360px]:grid-cols-4">
              {keys.map((key) => {
                const m = data.metrics[key]!;
                const d = DASHBOARD_METRICS[key];
                return (
                  <MetricCard
                    key={key}
                    label={d.label}
                    icon={<d.icon />}
                    value={formatMetric(m.value, d.kind, true)}
                    valueText={formatMetric(m.value, d.kind)}
                    delta={changeOf(m, d.kind)}
                    invert={d.invert}
                    comparedTo={comparedTo}
                    hint={hintOf(key, m)}
                    spark={m.series.length > 1 ? m.series.map((p) => p.value) : undefined}
                    href={hrefFor(key)}
                    action="Show its trend"
                    selected={key === metric}
                    scroll={false}
                    dense
                  />
                );
              })}
            </Stagger>
          </section>
        );
      })}

      <div className="space-y-6">
        <Panel
          label={`${about.label}, ${data.step === "day" ? "by day" : "by month"}`}
          title={
            <span className="flex items-center gap-2">
              <ChartNoAxesCombined className="size-4 text-brand-fg" aria-hidden />
              {about.label}
            </span>
          }
          description={about.about}
        >
          <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="num text-3xl font-extrabold tracking-tight text-fg-heading">
              {formatMetric(chosen.value, about.kind)}
            </span>
            <span className="text-sm text-fg-muted">
              {formatMetric(chosen.previous, about.kind)}{" "}
              {AT_A_MOMENT.includes(metric)
                ? `on ${dayWords(data.previous.to, "day")}`
                : comparedTo.replace(/^vs /, "in ")}
            </span>
          </div>
          <TrendChart
            title={`${about.label} ${data.step === "day" ? "by day" : "by month"}`}
            data={rows}
            series={[{ key: "value", label: about.label }]}
            unit={chartUnit}
            height={280}
          />
        </Panel>

        {data.money && (
          <Panel
            label="Monthly revenue by plan"
            title="Monthly revenue by plan"
            description="At the end of the period, after deals, before VAT."
          >
            {data.byPlan.length ? (
              <BreakdownBar
                title="Monthly revenue by plan"
                columns={3}
                // By name, so each plan keeps its colour as the figures move.
                parts={[...data.byPlan]
                  .sort((a, b) => a.plan.localeCompare(b.plan))
                  .map((p) => ({ label: `${p.plan} (${p.businesses})`, value: p.mrrKobo }))}
              />
            ) : (
              <p className="text-sm text-fg-muted">
                No paying subscriptions yet. They show here, by plan, once businesses pay.
              </p>
            )}
          </Panel>
        )}
      </div>

      <details className="group rounded-xl border border-line bg-surface p-5 shadow-card">
        <summary className="focus-ring cursor-pointer list-none rounded-md text-sm font-bold text-fg-heading">
          How these numbers are worked out
          <span className="ml-2 font-normal text-fg-muted">
            Lagos days. Test and live money are never mixed; this console shows {data.mode === "live" ? "live" : "test"}{" "}
            money.
          </span>
        </summary>
        <dl className="mt-4 grid gap-x-8 gap-y-3 text-sm md:grid-cols-2">
          {(Object.keys(DASHBOARD_METRICS) as MetricKey[])
            .filter((key) => data.metrics[key])
            .map((key) => (
              <div key={key}>
                <dt className="font-semibold text-fg">{DASHBOARD_METRICS[key].label}</dt>
                <dd className="text-fg-muted">{DASHBOARD_METRICS[key].about}</dd>
              </div>
            ))}
        </dl>
      </details>
    </div>
  );
}

/** A metric's line of context on its card. */
function hintOf(key: MetricKey, m: Metric): string | undefined {
  const d = m.detail ?? {};
  if (key === "churn") return `${d.rate ?? 0}% of paying`;
  if (key === "trialToPaid") return `${d.converted ?? 0} of ${counted(d.ended ?? 0, "trial")}`;
  if (key === "failedPayments" && d.amountKobo) return formatNaira(d.amountKobo, { compact: true });
  if (key === "ours" && d.platform !== undefined) return `Paystack ${formatNaira(d.platform, { compact: true })}`;
  return undefined;
}
