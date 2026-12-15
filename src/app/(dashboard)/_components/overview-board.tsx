"use client";

import Link from "next/link";
import {
  AlertTriangle,
  ChevronRight,
  FileClock,
  FileSignature,
  Percent,
  Receipt,
  TrendingUp,
  Wallet,
} from "lucide-react";

import { ForecastChart, TrendChart } from "@/components/charts";
import { EmptyState, MetricCard, Panel, StatCard } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { PeriodPicker } from "@/components/analytics";
import { delta, pointsDelta } from "@/lib/analytics/change";
import { PERIOD_LABELS, type PeriodRange, PRESET_PERIODS } from "@/lib/analytics/period";
import type { BatchView } from "@/lib/batches/service";
import { formatRange } from "@/lib/dates";
import type { Overview } from "@/lib/finance/overview";
import { formatNaira } from "@/lib/money";
import { Figure, margin } from "../reports/_components/reports-board";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1];
const day = (d: string) => formatRange({ from: d, to: d });
const ICONS = { overdue: FileClock, contract: FileSignature, approval: Receipt };

/** The money cards' periods: every preset, this month first. */
const OVERVIEW_PERIODS = PRESET_PERIODS;

/**
 * The whole business on one screen: the period's money (this month, unless another is chosen) against the same point last month, the
 * birds on the farm and what they're worth, who owes and is owed, Paystack, the trend and where
 * it's heading, each batch on its way to sale, and what needs someone's attention.
 */
export function OverviewBoard({
  data,
  batches,
  asked,
}: {
  data: Overview;
  batches: BatchView[];
  /** The period as chosen (its days may have been widened to whole months for the money). */
  asked: Pick<PeriodRange, "period" | "from" | "to">;
}) {
  const { current: month, year, previous: lastMonth } = data;
  const birds = batches.reduce((n, b) => n + b.liveBirds, 0);
  const spark = (key: "incomeKobo" | "costKobo" | "profitKobo") => data.trend.map((m) => m[key]);
  const thisMonth = asked.period === "month";
  // "this month", "last 30 days", or the days chosen.
  const when = thisMonth
    ? "this month"
    : asked.period === "custom"
      ? formatRange(month)
      : PERIOD_LABELS[asked.period].toLowerCase();
  const vs = thisMonth ? "vs this time last month" : "vs the period before";
  const widened = month.from !== asked.from || month.to !== asked.to;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodPicker period={asked} options={OVERVIEW_PERIODS} />
        {widened && (
          <p className="text-sm text-fg-muted">Money is counted in whole months, so this is {formatRange(month)}.</p>
        )}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label={`Income ${when}`}
          icon={<TrendingUp />}
          value={<Figure kobo={month.incomeKobo} />}
          valueText={formatNaira(month.incomeKobo)}
          delta={delta(month.incomeKobo, lastMonth.incomeKobo)}
          comparedTo={vs}
          hint={`${formatNaira(year.incomeKobo)} this year`}
          spark={spark("incomeKobo")}
          href="/reports"
          action="Open reports"
        />
        <MetricCard
          label={`Costs ${when}`}
          icon={<Receipt />}
          value={<Figure kobo={month.costKobo} />}
          valueText={formatNaira(month.costKobo)}
          delta={delta(month.costKobo, lastMonth.costKobo)}
          invert
          comparedTo={vs}
          hint={`${formatNaira(year.costKobo)} this year`}
          spark={spark("costKobo")}
          href="/reports"
          action="Open reports"
        />
        <MetricCard
          label="Net profit"
          icon={<Wallet />}
          value={<Figure kobo={month.profitKobo} />}
          valueText={formatNaira(month.profitKobo)}
          delta={delta(month.profitKobo, lastMonth.profitKobo)}
          comparedTo={vs}
          hint={`${formatNaira(year.profitKobo)} this year`}
          spark={spark("profitKobo")}
          href="/forecasts?measure=profit"
          action="Open forecasts"
        />
        <MetricCard
          label="Margin"
          icon={<Percent />}
          value={margin(month)}
          delta={pointsDelta(month.marginPct, lastMonth.marginPct)}
          comparedTo={vs}
          hint={`${margin(year)} this year`}
          href="/reports"
          action="Open reports"
        />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Live birds"
          value={birds.toLocaleString("en-NG")}
          hint={
            data.live.valueKobo === null
              ? `In ${batches.length} batch${batches.length === 1 ? "" : "es"}`
              : `Worth about ${formatNaira(data.live.valueKobo, { compact: true })} today`
          }
        />
        <StatCard
          label="Customers owe"
          value={<Figure kobo={data.owedKobo} />}
          hint={data.overdue.count ? `${formatNaira(data.overdue.kobo)} overdue` : "Nothing overdue"}
        />
        <StatCard
          label="We owe suppliers"
          value={<Figure kobo={data.owingKobo} />}
          hint={data.owingKobo ? "Unpaid, and payouts on their way" : "All paid"}
        />
        <StatCard
          label="In the wallet"
          value={data.walletKobo === null ? "–" : <Figure kobo={data.walletKobo} />}
          hint={data.walletKobo === null ? "Payments are recorded by hand" : "Paid online, less what went out"}
        />
      </div>

      {data.alerts.length > 0 && (
        <Panel
          title={
            <span className="flex items-center gap-2">
              <AlertTriangle className="size-4 text-warning-fg" aria-hidden /> Needs attention
            </span>
          }
          flush
        >
          <ul className="divide-y divide-line">
            {data.alerts.map((a) => {
              const Icon = ICONS[a.kind];
              return (
                <li key={`${a.kind}-${a.href}`}>
                  <Link href={a.href} className="focus-ring flex items-center gap-3 px-5 py-3 hover:bg-surface-subtle">
                    <Icon className="size-4 shrink-0 text-fg-muted" aria-hidden />
                    <span className="min-w-0 flex-1 space-y-0.5">
                      <span className="block font-semibold text-fg">{a.title}</span>
                      <span className="block text-xs text-fg-muted">{a.detail}</span>
                    </span>
                    <ChevronRight className="size-4 text-fg-subtle" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Income and costs" description="The last twelve months, as invoiced; this month so far.">
          <TrendChart
            title="Income and costs by month"
            data={data.trend.map((m) => ({ label: short(m.month), income: m.incomeKobo, costs: m.costKobo }))}
            series={[
              { key: "income", label: "Income" },
              { key: "costs", label: "Costs" },
            ]}
          />
        </Panel>
        <Panel
          title="Income ahead"
          description={
            !data.forecast.method
              ? "Once a whole month is behind you, this month and the next two show here."
              : data.forecast.lowConfidence
                ? "This month and the next two, on the line so far. A rough guide until there are six months behind it."
                : "This month and the next two, carrying on the trend so far."
          }
        >
          {data.forecast.method ? (
            <ForecastChart
              title="Income by month, and the next three"
              measure="Income"
              data={data.forecast.points.map((p) => ({
                label: short(p.month),
                actual: p.actualKobo,
                forecast: p.forecastKobo,
                low: p.lowKobo,
                high: p.highKobo,
              }))}
            />
          ) : (
            <EmptyState
              title="Nothing to carry on yet"
              description="The forecast starts after your first whole month."
            />
          )}
        </Panel>
      </div>

      <Panel
        title="Heading to sale"
        description="Each batch on the farm, and where it ends up if it carries on as it is."
        actions={
          <Link href="/forecasts" className="focus-ring rounded-md text-sm font-semibold text-brand-fg">
            Forecasts
          </Link>
        }
        flush
      >
        {batches.length ? (
          <ul className="divide-y divide-line">
            {[...batches]
              // Soonest sale first.
              .sort(
                (a, b) =>
                  (data.headingToSale.find((x) => x.batchId === a.id)?.saleOn ?? "9").localeCompare(
                    data.headingToSale.find((x) => x.batchId === b.id)?.saleOn ?? "9",
                  ) || a.code.localeCompare(b.code),
              )
              .map((b) => {
                const mortality = b.placed
                  ? Math.round(((b.totals.deaths + b.totals.culls) / b.placed) * 1000) / 10
                  : 0;
                const p = data.headingToSale.find((x) => x.batchId === b.id);
                return (
                  <li key={b.id}>
                    <Link
                      href={`/batches/${b.id}`}
                      className="focus-ring grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-surface-subtle sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
                    >
                      <span className="min-w-0 space-y-0.5">
                        <span className="block font-mono font-semibold text-fg">{b.code}</span>
                        <span className="block truncate text-xs text-fg-muted">
                          Day {b.ageDays} · {b.liveBirds.toLocaleString("en-NG")} birds · {b.houseName}
                        </span>
                      </span>
                      <span className="hidden min-w-0 text-sm sm:block">
                        <span className="block text-xs text-fg-muted">Sells around</span>
                        <span className="block text-fg">
                          {p ? (p.daysLeft ? `${day(p.saleOn)}, in ${p.daysLeft} days` : "Ready now") : "–"}
                        </span>
                      </span>
                      <span className="hidden min-w-0 text-sm sm:block">
                        <span className="block text-xs text-fg-muted">Sales to come</span>
                        <span className="num block text-fg">
                          {p?.price ? formatNaira(p.salesKobo, { compact: true }) : "–"}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <Badge tone={mortality >= 5 ? "danger" : mortality >= 3 ? "warning" : "neutral"}>
                          {mortality.toLocaleString("en-NG")}% lost
                        </Badge>
                        <ChevronRight className="size-4 text-fg-subtle" aria-hidden />
                      </span>
                      <span className="col-span-2 text-xs text-fg-muted sm:hidden">
                        {p
                          ? p.daysLeft
                            ? `Sells around ${day(p.saleOn)}, in ${p.daysLeft} days`
                            : "Ready to sell now"
                          : ""}
                        {p?.price ? ` · ${formatNaira(p.salesKobo, { compact: true })} to come` : ""}
                      </span>
                    </Link>
                  </li>
                );
              })}
          </ul>
        ) : (
          <p className="px-5 py-6 text-sm text-fg-muted">No batches on the farm right now.</p>
        )}
      </Panel>
    </div>
  );
}
